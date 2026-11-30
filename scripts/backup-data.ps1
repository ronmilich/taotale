[CmdletBinding(DefaultParameterSetName = 'Backup')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Backup')][switch]$Backup,
    [Parameter(Mandatory, ParameterSetName = 'Restore')][switch]$Restore,
    [Parameter(Mandatory, ParameterSetName = 'Restore')]
    [Parameter(ParameterSetName = 'Backup')][string]$Path,
    [Parameter(ParameterSetName = 'Backup')][ValidatePattern('^[a-z0-9][a-z0-9_-]*$')][string]$Project,
    [Parameter(ParameterSetName = 'Restore')][ValidateRange(1, 65535)][int]$Port = 18081,
    [string]$EnvFile
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath
$composeFile = Join-Path $repo 'infra/compose.yaml'
if (!$EnvFile) { $EnvFile = Join-Path $repo 'infra/.env' }
$EnvFile = (Resolve-Path -LiteralPath $EnvFile).ProviderPath
$compose = @('compose', '--env-file', $EnvFile, '--file', $composeFile)
$configKeys = @('CLEANUP_INTERVAL', 'TTS_MAX_CONCURRENT_GENERATIONS', 'TTS_MAX_GENERATIONS_PER_HOUR', 'TAOTALE_DEV_ORIGIN')

function Invoke-Docker {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker command '$($args[0])' failed (exit $LASTEXITCODE)." }
}

function Get-Container([string]$Service) {
    $ids = @(Invoke-Docker @compose ps --all --quiet $Service)
    if ($ids.Count -ne 1 -or $ids[0] -cnotmatch '^[0-9a-f]{12,64}$') {
        throw "Expected one Compose container for $Service."
    }
    $ids[0]
}

function Get-ContainerState([string]$Container) {
    Invoke-Docker inspect --format '{{json .State}}' $Container | ConvertFrom-Json
}

function Assert-MediaMount([string]$Container) {
    $mounts = @(Invoke-Docker inspect --format '{{json .Mounts}}' $Container | ConvertFrom-Json |
        Where-Object { $_.Destination -eq '/var/lib/taotale/media' -and $_.Type -eq 'volume' -and $_.Name -eq "${Project}_media" })
    if ($mounts.Count -ne 1) { throw "Expected the named media volume for $Project." }
}

function Get-DatabaseDigest([string]$DatabaseContainer) {
    $remote = '/tmp/taotale-' + [guid]::NewGuid().ToString('N') + '.sql'
    Invoke-Docker cp (Join-Path $PSScriptRoot 'backup-snapshot.sql') "${DatabaseContainer}:$remote" | Out-Null
    try {
        $result = Invoke-Docker exec $DatabaseContainer bash -o pipefail -c 'psql -XAtq -U taotale -d taotale -f $1 | sha256sum' snapshot $remote
        $digest = $result.Split(' ')[0]
        if ($digest -cnotmatch '^[0-9a-f]{64}$') { throw 'Could not calculate the database checksum.' }
        $digest
    } finally {
        Invoke-Docker exec $DatabaseContainer rm -f -- $remote | Out-Null
    }
}

function Get-Metadata {
    $json = Invoke-Docker @compose run --rm --no-deps -T api -check-backup
    $metadata = ($json -join "`n") | ConvertFrom-Json
    if (!$metadata.appVersion -or !$metadata.schemaRevision -or !$metadata.segmentation) {
        throw 'The backend returned incomplete backup metadata.'
    }
    $metadata
}

function Get-Sha256([string]$File) {
    (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Protect-BackupDirectory([string]$Directory) {
    $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetOwner($owner)
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($identity in $owner, $system) {
        $rule = [Security.AccessControl.FileSystemAccessRule]::new(
            $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $Directory -AclObject $acl
}

function Invoke-MediaTool([string]$ApiContainer, [string]$DatabaseContainer, [string]$Directory, [string]$Mode) {
    $image = Invoke-Docker inspect --format '{{.Image}}' $DatabaseContainer
    $mount = "${ApiContainer}:ro"
    $hostMode = 'rw'
    if ($Mode -eq 'restore') {
        $mount = "${ApiContainer}:rw"
        $hostMode = 'ro'
    }
    Invoke-Docker run --rm --network none --volumes-from $mount --volume "${Directory}:/backup:${hostMode}" `
        --volume "${PSScriptRoot}:/tools:ro" --entrypoint bash $image -e /tools/backup-media.sh $Mode
}

if ($Backup) {
    if (!$Path) {
        $documents = [Environment]::GetFolderPath('MyDocuments')
        if (!$documents) { throw 'Specify an external backup directory with -Path.' }
        $name = 'TaoTale-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
        $Path = Join-Path $documents $name
    }
    $Path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
    if (Test-Path -LiteralPath $Path) { throw 'The backup directory must be new.' }
    $parent = Get-Item -LiteralPath (Split-Path -Parent $Path)
    if (!$parent.PSIsContainer) { throw 'Create the parent backup directory first.' }
    for ($ancestor = $parent; $null -ne $ancestor; $ancestor = $ancestor.Parent) {
        if ($ancestor.FullName -ieq $repo -or ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Use a backup destination outside the source tree with no directory redirects.'
        }
    }

    if (!$Project) {
        $db = Get-Container db
        $labels = Invoke-Docker inspect --format '{{json .Config.Labels}}' $db | ConvertFrom-Json
        $Project = $labels.'com.docker.compose.project'
        if ($Project -cnotmatch '^[a-z0-9][a-z0-9_-]*$') { throw 'Could not identify the configured Compose project.' }
    }
    $compose += @('--project-name', $Project)
    $lock = New-Object Threading.Mutex($false, "TaoTale-backup-$Project")
    if (!$lock.WaitOne(0)) { $lock.Dispose(); throw "A backup for $Project is running." }
    $resume = $false
    $partial = $null
    $dump = '/tmp/taotale-' + [guid]::NewGuid().ToString('N') + '.dump'
    try {
        $db = Get-Container db
        $api = Get-Container api
        Assert-MediaMount $api
        $resume = (Get-ContainerState $api).Running
        if ($resume) { Invoke-Docker @compose stop api | Out-Null }
        $stopped = Get-ContainerState $api
        if ($stopped.Status -ne 'exited' -or $stopped.ExitCode -ne 0) { throw 'The API must shut down cleanly before backup.' }
        $metadata = Get-Metadata
        $nonsecret = [ordered]@{}
        foreach ($entry in (Invoke-Docker inspect --format '{{json .Config.Env}}' $api | ConvertFrom-Json)) {
            $pair = $entry -split '=', 2
            if ($configKeys -contains $pair[0]) { $nonsecret[$pair[0]] = $pair[1] }
        }
        $partial = $Path + '.' + [guid]::NewGuid().ToString('N') + '.partial'
        [IO.Directory]::CreateDirectory($partial) | Out-Null
        Protect-BackupDirectory $partial
        $timestamp = [DateTime]::UtcNow.ToString('o')
        try {
            Invoke-Docker exec $db pg_dump -U taotale --format=custom --file=$dump taotale | Out-Null
            Invoke-Docker exec $db pg_restore --list $dump | Out-Null
            Invoke-Docker cp "${db}:$dump" (Join-Path $partial 'database.dump') | Out-Null
        } finally {
            Invoke-Docker exec $db rm -f -- $dump | Out-Null
        }
        $databaseDigest = Get-DatabaseDigest $db
        Invoke-MediaTool $api $db $partial backup
        $end = Get-ContainerState $api
        if ($end.Running -or $end.FinishedAt -ne $stopped.FinishedAt -or (Get-Container api) -ne $api) {
            throw 'The source API restarted during backup. Repeat the backup with the source quiescent.'
        }
        $files = [ordered]@{}
        foreach ($name in 'database.dump', 'media.tar.gz', 'media.sha256') {
            $files[$name] = Get-Sha256 (Join-Path $partial $name)
        }
        [ordered]@{
            formatVersion = 1
            timestampUtc = $timestamp
            appVersion = $metadata.appVersion
            schemaRevision = $metadata.schemaRevision
            segmentation = @($metadata.segmentation)
            configuration = $nonsecret
            databaseContentSha256 = $databaseDigest
            files = $files
        } | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $partial 'manifest.json') -Encoding UTF8
        [IO.Directory]::Move($partial, $Path)
        $partial = $null
        Write-Output $Path
    } finally {
        try {
            if ($partial) { Write-Warning "Incomplete backup was left at $partial." }
            if ($resume) { Invoke-Docker @compose start api | Out-Null }
        } finally {
            $lock.ReleaseMutex()
            $lock.Dispose()
        }
    }
} else {
    $Path = (Resolve-Path -LiteralPath $Path).ProviderPath
    $manifest = Get-Content -LiteralPath (Join-Path $Path 'manifest.json') -Raw | ConvertFrom-Json
    if ($manifest.formatVersion -ne 1 -or $manifest.databaseContentSha256 -cnotmatch '^[0-9a-f]{64}$') { throw 'Unsupported or incomplete backup manifest.' }
    foreach ($name in 'database.dump', 'media.tar.gz', 'media.sha256') {
        if ((Get-Sha256 (Join-Path $Path $name)) -cne $manifest.files.$name) {
            throw "Backup checksum mismatch for $name."
        }
    }

    $Project = 'taotale-restore-' + [guid]::NewGuid().ToString('N')
    $compose += @('--project-name', $Project)
    $prior = @{}
    $settings = @{ PORT = [string]$Port }
    foreach ($key in $configKeys) {
        if ($manifest.configuration.PSObject.Properties[$key]) { $settings[$key] = [string]$manifest.configuration.$key }
    }
    try {
        foreach ($key in $settings.Keys) {
            $prior[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
            [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process')
        }
        if (@(Invoke-Docker volume ls --quiet --filter "label=com.docker.compose.project=$Project").Count) {
            throw "Restore project $Project already has volumes."
        }
        Invoke-Docker @compose build api | Out-Null
        Invoke-Docker @compose up --wait db | Out-Null
        Invoke-Docker @compose create --no-build api | Out-Null
        $api = Get-Container api
        $db = Get-Container db
        Assert-MediaMount $api
        $existing = Invoke-Docker exec $db psql -XAtq -U taotale -d taotale -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"
        if ($existing -ne '0') { throw 'Restore requires a new empty database.' }
        Invoke-Docker cp (Join-Path $Path 'database.dump') "${db}:/tmp/taotale.dump" | Out-Null
        try {
            Invoke-Docker exec $db pg_restore -U taotale -d taotale --single-transaction --exit-on-error --no-owner --no-privileges /tmp/taotale.dump | Out-Null
        } finally {
            Invoke-Docker exec $db rm -f -- /tmp/taotale.dump | Out-Null
        }
        Invoke-MediaTool $api $db $Path restore
        if ((Get-DatabaseDigest $db) -cne $manifest.databaseContentSha256) { throw 'Restored database rows differ from the backup.' }
        $metadata = Get-Metadata
        if ($metadata.appVersion -cne $manifest.appVersion -or $metadata.schemaRevision -ne $manifest.schemaRevision -or
            ($metadata.segmentation | ConvertTo-Json -Compress -Depth 4) -cne ($manifest.segmentation | ConvertTo-Json -Compress -Depth 4)) {
            throw 'Restore requires a build with the recorded app, schema and segmentation versions.'
        }
        Invoke-Docker @compose up --no-build --wait | Out-Null
        $deadline = [DateTime]::UtcNow.AddSeconds(30)
        do {
            try {
                Invoke-RestMethod -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$Port/health/ready" | Out-Null
                break
            } catch {
                if ([DateTime]::UtcNow -ge $deadline) { throw }
                Start-Sleep -Milliseconds 300
            }
        } while ($true)
        Write-Output $Project
    } catch {
        Write-Warning "Restore did not complete. Inspect the independent Compose project $Project."
        throw
    } finally {
        foreach ($key in $prior.Keys) { [Environment]::SetEnvironmentVariable($key, $prior[$key], 'Process') }
    }
}
