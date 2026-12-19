# TaoTale

The SolidJS app lives in [frontend](frontend/README.md), the Go service in [backend](backend/README.md), and the Compose stack in [infra](infra). The [roadmap](docs/Q1/taotale-roadmap.md) tracks milestone status.

The [Q2 documentation index](docs/Q2/README.md) links the Import, Practice and Library Item Series specifications, work plans and milestone reports.

## Run locally on Windows

Start Docker Desktop. On first setup, copy `infra/.env.example` to `infra/.env` and set `POSTGRES_PASSWORD`. Keep the same password when reusing the database volume.

Run this from the repository root.

```powershell
.\taotale.cmd
```

This builds the frontend and backend and starts PostgreSQL. The backend serves the built frontend on the same port as the API. With the default port, open the [TaoTale Library](http://127.0.0.1:8080/library).

To generate audio with Azure Speech, set `TAOTALE_BACKEND_TARGET=speech-runtime` in `infra/.env` and fill in `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`. Run the same start command to rebuild with the speech runtime. Settings shows its local readiness and provides backup and restore commands.

To stop the stack and keep your database and recordings, run this from the root.

```powershell
.\taotale.cmd stop
```

## Read and organize a Series

In **Library**, create a Series in the reading language. Choose **Create new chapter** to use the ordinary Editor or **Add existing items** to append standalone items in selection order. Under **Manage Series**, drag a chapter handle, select the source and destination handles in turn, or press Space, use the arrow keys and press Enter. Escape cancels. Deleting the Series leaves the items in your Library.

Cards show reading status or availability. Open a chapter in the Reader to play it or set its status manually. A draft blocks the adjacent navigation button. Use the chapter picker to open a different published chapter. Each recording has its own browser-local resume position.

In **Import → Items & Series**, paste or upload [UTF-8 JSON with both root arrays](docs/Q2/records/series-M7.md). Items arrive as drafts without speech generation. If the response is lost, stay on the page and choose **Recover import** within 24 hours. Check the Library before submitting a new copy.

Before upgrading a populated installation, review the [Series release checks and cutover steps](docs/Q2/records/series-M8.md) and make a paired backup.

## Import vocabulary from JSON

Open **Import**, choose the learning language, then paste a JSON array or upload a UTF-8 `.json` file. **Load example** provides a working sample. Each row needs a `word` and may include `reading`, `meaning` and `note`. A batch can contain up to 500 rows and 1,000,000 UTF-8 bytes.

Choose **Review import** to edit rows and assign existing Topics. New words start selected. Select an existing word to update it. Omitting a field preserves its value and supplying `null` clears it. **Import N words** saves the selection. If the save response is lost, keep the page open and choose **Recover import**. Results show the saved counts and the progress of Library matching separately. Automatic matching is available for Mandarin. [Import acceptance and release report](docs/Q2/records/M07-import-release.md)

## Back up and restore on Windows

Run these commands in PowerShell from the repository root.

```powershell
$backup = powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\backup-data.ps1 -Backup
$restore = powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\backup-data.ps1 -Restore -Path $backup
```

The backup pauses the API for the same Compose project as the launcher and stores a PostgreSQL dump, media archive and checksum manifest together in Documents. To back up another installation, pass its name with `-Project`. Use `-Path` with `-Backup` to choose a new folder outside the source tree. The script restricts the folder to your Windows account and SYSTEM. Save local credentials and your browser profile separately.

Restore uses a new Compose project with its own database and media volumes. It checks the archive hashes, database rows, media file hashes, and recording durations before opening the restored Library at `http://127.0.0.1:18081/library`. Use `-Port` to choose another free port. Use the checkout that produced the backup and a local `infra/.env` with the desired PostgreSQL password and runtime credentials. A failed restore prints the project name for inspection.

Rehearse against disposable data with `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\test-backup.ps1` while ports 18445 and 18446 are free.

## Import a Mandarin Reader backup

With Python 3.11 or later and Docker Desktop, point the importer at the verified TAO-01 folder containing `database.dump`, `media.tgz` and `verification.json`. Run it from the repository root with Linux containers enabled.

```powershell
$legacy = 'C:\backups\Mandarin Reader\verified'
python scripts/import-legacy.py $legacy
```

The dry run verifies both archive checksums, restores a disposable database, and converts its rows in a fresh schema. The report lists source and destination counts, affected UUIDs, oversized cover sizes, per-file hashes, and a digest of the converted database. It validates each recording against the original Mandarin fingerprint, decoded duration, and stored segment offsets. All processing of backup contents takes place locally.

Review the report. Both the cover bytes and the item links survive import. The 1 MB (1,000,000 bytes) upload limit applies to future replacements. For an unsupported difficulty, supply a UTF-8 JSON object keyed by the reported item UUID, with an owner-selected value of `"beginner"`, `"intermediate"`, `"advanced"`, or `null`. Pass its path with `--difficulty-map` on both runs. The converted manifest records the original and selected values.

Once approved, use the report's `approval` digest and a new sibling directory. Repeating the command verifies the existing bundle. An altered input, mapping, or converted database produces a different approval digest.

```powershell
$converted = 'C:\backups\Mandarin Reader\taotale-converted'
$approved = Read-Host 'Paste the approved report digest'
python scripts/import-legacy.py $legacy --approve $approved --output $converted
```

Restore the converted folder with the Windows restore command above. Keep the original TAO-01 bundle for rollback and historical inspection. It retains expired request/response records and released generations whose target has been retired. The importer rejects unfinished jobs and unexpired replay records.

The [legacy rehearsal](docs/Q1/records/tao-46-legacy-rehearsal.md) covers source-to-restore verification and Reader playback. The [MVP acceptance report](docs/Q1/records/tao-51-mvp-acceptance.md) records the merged library, its backup checksums and the cutover and rollback procedure.

## Development checks

Install Node 24.19.0 from `.nvmrc`, pnpm 11.25.0 from `frontend/package.json`, and Go 1.27.5 from `backend/go.mod`. Docker runs the pinned Gitleaks scanner and the local database stack.

- In `frontend/`, run `pnpm install --frozen-lockfile`. Run `pnpm format` to format source. The CI checks are `pnpm check:ui`, `pnpm check:ui:test`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test --run`, and `pnpm build`.
- In `backend/`, run `gofmt -w ./cmd ./db ./internal`, then `go mod verify`, `go vet ./...`, and `go test -race ./...`. CI also runs Staticcheck v0.8.2.
- From the repository root, run `sh scripts/sqlc.sh diff` to check generated database queries and `bash scripts/test-db.sh` to test migration, seed and restore against disposable PostgreSQL.
- Run `python scripts/test-legacy-import.py PATH_TO_MANDARIN_READER` against the TAO-01 revision to exercise unsupported difficulties, vocabulary provenance and repeat imports with synthetic data.
- After installing frontend dependencies and Playwright Chromium, run `python scripts/quality.py` from the root. The script generates the bilingual F7 dataset in a disposable Compose project and saves performance results and UI screenshots in `.work/quality`. [Reference results and CI budgets](docs/Q1/records/tao-47-48-quality-baseline.md)
- Run `python scripts/test-faults.py` with the same prerequisites to verify database outage recovery, revision failures, Reader fallback and privacy on disposable volumes. [Fault and dependency scan results](docs/Q1/records/tao-49-fault-verification.md)
- Run `node frontend/scripts/speech-smoke.mjs --mock` to rehearse the bilingual Reader release check. [Live Azure smoke and listening review](docs/Q1/records/tao-50-azure-smoke.md)
- Update `backend/api/openapi.yaml` before implementing handlers. In `frontend/`, run `pnpm api:generate` to refresh the declarations and `pnpm api:check` to lint the contract and check freshness.
- From the repository root, run `git config core.hooksPath .githooks` to enable the pre-commit hook. It checks staged whitespace and secrets, Go formatting and vet, and frontend formatting, lint and UI dependencies. Run `sh scripts/check-secrets.sh` in Git Bash or another POSIX shell to scan Git history.

The frontend uses native controls and app-owned styling. Document the purpose of a new runtime dependency before adding it to the allowlist in `frontend/scripts/check-ui.mjs`.
