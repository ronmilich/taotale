# Run in a separate Windows PowerShell process with ports 18445 and 18446 free.
# The source and restore projects are disposable. The synthetic backup is kept in TEMP.
$ErrorActionPreference = 'Stop'
$workspace = Split-Path -Parent $PSScriptRoot
$destination = Join-Path ([IO.Path]::GetTempPath()) ('TaoTale 44 rehearsal ' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[IO.Directory]::CreateDirectory($destination) | Out-Null
$project = 'taotale-test-backup-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$envfile = Join-Path $destination 'rehearsal.env'
$bundle = Join-Path $destination 'Verified backup'
$composeFile = Join-Path $workspace 'infra/compose.yaml'
$testPassword = [guid]::NewGuid().ToString('N')
@("POSTGRES_PASSWORD=$testPassword", "COMPOSE_PROJECT_NAME=$project", 'TAOTALE_BACKEND_TARGET=mock-runtime', 'PORT=18445') | Set-Content -LiteralPath $envfile
$env:POSTGRES_PASSWORD = $testPassword
$env:TAOTALE_BACKEND_TARGET = 'mock-runtime'
$env:PORT = '18445'
$source = @('compose','--env-file',$envfile,'-f',$composeFile,'-p',$project)
function Docker {
    & docker.exe @args
    if ($LASTEXITCODE) { throw "Docker exited $LASTEXITCODE." }
}
function Request($port, $route, $method = 'GET', $data, $idempotency = $false, $key = [guid]::NewGuid().ToString()) {
    $options = @{ UseBasicParsing=$true; Uri="http://127.0.0.1:$port/api/v1$route"; Method=$method }
    if ($data) { $options.Body = [Text.Encoding]::UTF8.GetBytes(($data|ConvertTo-Json -Depth 7 -Compress)); $options.ContentType = 'application/json' }
    if ($idempotency) { $options.Headers = @{'Idempotency-Key' = $key} }
    Invoke-RestMethod @options
}
function Wait-Ready($port) {
    for ($i=0;$i -lt 60;$i++) {
        try { Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$port/health/ready" -TimeoutSec 2 | Out-Null; return } catch { Start-Sleep -Milliseconds 500 }
    }
    throw "App did not become ready on port $port."
}
function AssetHash($url) {
    $file = Join-Path $destination 'download.bin'
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file
    (Get-FileHash -LiteralPath $file).Hash
}
$restored = $null
try {
    Docker @source build api | Out-Null
    Docker @source up --no-build --wait
    Wait-Ready 18445
    $coverData = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQMEgAAAD0AKHM0q+FAAAAAElFTkSuQmCC')
    $coverFile = Join-Path $destination 'cover.png'
    [IO.File]::WriteAllBytes($coverFile, $coverData)
    $cover = Invoke-RestMethod -UseBasicParsing -Uri 'http://127.0.0.1:18445/api/v1/storage/images' -Method POST -InFile $coverFile -ContentType 'image/png'
    $topic = Request 18445 '/topics' POST @{name='Backup rehearsal'}
    $fixtures = foreach ($language in 'zh-CN','ko-KR') {
        $word = if ($language -eq 'zh-CN') { [string][char]0x4F60 + [char]0x597D } else { [string][char]0xC548 + [char]0xB155 }
        $sourceText = $word + [char]0x3002
        $preview = Request 18445 '/tts/previews' POST @{languageCode=$language;sourceText=$sourceText;voiceId="$language-mock";speakingRate=1} $true
        for ($i=0;$i -lt 40;$i++) {
            $job = Request 18445 "/tts/previews/$($preview.generationId)"
            if ($job.status -eq 'READY') { break }
            if ($job.status -eq 'FAILED') { throw "Mock speech failed for $language." }
            Start-Sleep -Milliseconds 250
        }
        if ($job.status -ne 'READY') { throw "Mock speech timed out for $language." }
        $published = Request 18445 '/items/publish' POST @{languageCode=$language;title="Restore fixture $language";sourceText=$sourceText;previewGenerationId=$preview.generationId;notes="Notes for $language";topicIds=@($topic.id);coverImageId=$cover.id;isFavorite=$true} $true
        $path = "/items/$($published.itemId)"
        $entry = Request 18445 '/vocabulary' POST @{languageCode=$language;word=$word;meaning="Meaning for $language";itemId=$published.itemId;topicIds=@($topic.id)}
        $article = Request 18445 $path
        if (!$article.isFavorite -or !$article.notes -or !$article.transcript.segments -or !$article.audioAssetId -or $article.coverImageId -ne $cover.id) {
            throw "Rehearsal fixture incomplete for $language."
        }
        $audioPath = "$path/audio?audioAssetId=$($article.audioAssetId)"
        @{
            path = $path; article = ($article | ConvertTo-Json -Depth 12 -Compress)
            vocab = "/vocabulary/$($entry.id)"
            word = (Request 18445 "/vocabulary/$($entry.id)" | ConvertTo-Json -Depth 12 -Compress)
            audioPath = $audioPath; audioHash = (AssetHash "http://127.0.0.1:18445/api/v1$audioPath")
        }
    }
    # Keep a confirmed review, its Undo checkpoint and the opposite prompt live across restore.
    $start = @{sessionId=[guid]::NewGuid().ToString();config=@{languageCode='zh-CN';workflow='CUSTOM';direction='MIXED';size='ALL';filters=@{status='LEARNING'}}}
    $sessionPath = "/practice/sessions/$($start.sessionId)"
    $started = Request 18445 '/practice/sessions' POST $start $true
    $command = @{controllerToken=$started.controllerToken;expectedVersion=$started.session.version;attemptId=$started.session.currentAttempt.attemptId}
    $revealed = Request 18445 "$sessionPath/reveal" POST $command $true
    $command.expectedVersion = $revealed.session.version
    $command.rating = 'HARD'
    $rateKey = [guid]::NewGuid().ToString()
    $rated = Request 18445 "$sessionPath/rate" POST $command $true $rateKey
    if ($rated.session.status -ne 'ACTIVE' -or $rated.session.undoAttemptId -ne $command.attemptId -or $rated.session.progress.ratedInitial -ne 1) { throw 'Practice fixture incomplete.' }
    $coverHash = AssetHash "http://127.0.0.1:18445/api/v1/storage/images/$($cover.id)"
    $script = Join-Path $workspace 'scripts/backup-data.ps1'
    $out = & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $script -Backup -Path $bundle -EnvFile $envfile
    if ($LASTEXITCODE -or $out -ne $bundle) { throw 'Unexpected backup output.' }
    if (!(Get-Acl -LiteralPath $bundle).AreAccessRulesProtected) { throw 'Backup ACL still inherits its parent permissions.' }
    Wait-Ready 18445
    $restored = & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $script -Restore -Path $bundle -Port 18446 -EnvFile $envfile
    if ($LASTEXITCODE -or $restored -cnotmatch '^taotale-restore-[0-9a-f]{32}$') { throw 'Restore did not return its project name.' }
    Wait-Ready 18446
    foreach ($fixture in $fixtures) {
        if ((Request 18446 $fixture.path | ConvertTo-Json -Depth 12 -Compress) -cne $fixture.article) { throw 'Restored Reader payload differs.' }
        if ((Request 18446 $fixture.vocab | ConvertTo-Json -Depth 12 -Compress) -cne $fixture.word) { throw 'Restored vocabulary differs.' }
        if ((AssetHash "http://127.0.0.1:18446/api/v1$($fixture.audioPath)") -cne $fixture.audioHash) { throw 'Restored audio differs.' }
        $reader = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:18446$($fixture.path)"
        if ($reader.StatusCode -ne 200) { throw 'Restored Reader URL failed.' }
    }
    if ((AssetHash "http://127.0.0.1:18446/api/v1/storage/images/$($cover.id)") -cne $coverHash) { throw 'Restored cover differs.' }
    Write-Host "Verified Mandarin and Korean Reader payloads, vocabulary, notes, favorites, topics, audio, and cover bytes. Bundle is at $bundle."
    $replayed = Request 18446 "$sessionPath/rate" POST $command $true $rateKey
    if ($replayed.appliedVersion -ne $rated.appliedVersion -or
        ($replayed.session | ConvertTo-Json -Depth 12 -Compress) -cne ($rated.session | ConvertTo-Json -Depth 12 -Compress)) { throw 'Restored review replay diverged.' }
    try {
        Request 18446 "$sessionPath/rate" POST $command $true
        throw 'Restored session accepted a stale version.'
    } catch {
        if ([int]$_.Exception.Response.StatusCode -ne 409) { throw }
    }
    $undo = Request 18446 "$sessionPath/undo" POST @{controllerToken=$started.controllerToken;expectedVersion=$rated.session.version;attemptId=$command.attemptId} $true
    if ($undo.session.currentAttempt.phase -ne 'REVEALED' -or $undo.session.currentAttempt.attemptId -ne $command.attemptId -or $undo.session.progress.ratedInitial -ne 0) { throw 'Restored Undo checkpoint failed.' }
    Write-Host 'Verified active Practice, retained review receipt, version fence and Undo.'
    $checksums = Join-Path $bundle 'media.sha256'
    $original = [IO.File]::ReadAllBytes($checksums)
    try {
        Add-Content -LiteralPath $checksums -Value 'tampered'
        $message = try {
            & $script -Restore -Path $bundle -Port 18446 -EnvFile $envfile
            'Unexpected acceptance'
        } catch {
            $_.Exception.Message
        }
        if ($message -ne 'Backup checksum mismatch for media.sha256.') { throw $message }
    } finally {
        [IO.File]::WriteAllBytes($checksums, $original)
    }
    Write-Host 'Tampered backup was rejected before restore.'
} finally {
    if ($restored -cmatch '^taotale-restore-[0-9a-f]{32}$') { Docker compose --env-file $envfile -f $composeFile -p $restored down --volumes }
    Docker @source down --volumes
}
