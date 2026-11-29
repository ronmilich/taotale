# TAO-49 fault, security and privacy verification

Verified on 29 November 2026 on Windows with Docker Desktop, PostgreSQL 17.11, schema revision 10 and Go 1.27.4. The run used the TAO-49 changes on top of `870aa2a`, fresh database and media volumes, synthetic documents and the mock speech provider.

| Release gate | Fault or boundary | Observed result |
| --- | --- | --- |
| NFR-06 | A worker process was killed inside synthesis with another job still queued. | Startup marked both jobs `GENERATION_INTERRUPTED`, removed the partial staging file and returned the original IDs on replay. The replacement provider received its first call only after explicit admission with a fresh key. |
| NFR-06 | PostgreSQL stopped while the packaged API held its worker lock. The rehearsal then changed one recorded migration checksum. | The worker exited on loss of its database session. Starting the API with the mismatched checksum failed. After restoring the checksum and starting the API, the published item, transcript, asset ID and MP3 bytes matched their pre-outage values. |
| NFR-13 | Concurrent generation requests, an expired preview, and a replay after a failed revision. | Concurrent requests for one intent produced one job and receipt. Reusing a key for a different intent returned 409. The expired preview could neither play nor attach. The failed revision returned its original job after restart. |
| NFR-13 | Full media volume, unwritable staging, provider failure and a forced failure of the READY transaction. | A cover upload to a full 1 MiB filesystem returned 507 and left no partial file. Read-only staging failed revision generation with `STORAGE_PERMISSION_DENIED`. The prior published recording remained playable. The rollback fixture found no new asset or staged file after recovery. |
| NFR-06 / NFR-13 | Missing, truncated or altered media and invalid timing. | Candidate validation rejected malformed audio and overlapping or incomplete boundaries. The integrity check detected missing files, checksum and duration mismatches, and undecodable audio. Desktop and tablet Chromium kept the original text readable through corrupt timing and a failed audio fetch, then recovered playback on retry. |
| NFR-09 | Network, filesystem and upload boundaries. | Docker published only the API on IPv4 loopback. PostgreSQL had no host port. Router tests rejected non-local Host values, mismatched Origins and cross-site writes. Media tests rejected invalid resource paths, a linked storage directory, mismatched image formats, oversized dimensions and uploads above 1,000,000 bytes. The packaged frontend now uses a rooted filesystem for static files as well. |
| NFR-09 | Private data in logs, errors and the browser bundle. | A forced database constraint failure rolled back the write and returned a typed 503 with a request ID. Synthetic title, source, database password and speech-key markers were absent from the error, API and database logs, and packaged client files. Gitleaks found no secrets in those logs or client files, or in the 46 commits scanned. |

PostgreSQL now uses terse error logs and suppresses the failing SQL statement for ordinary errors. The rehearsal checks that the database still logged the constraint failure and the API still logged the request. A separate router test checks redaction of request headers, bodies, URLs and panic values. [PostgreSQL logging settings](https://www.postgresql.org/docs/17/runtime-config-logging.html)

## Dependency scans

The initial Go scan reported seven reachable advisories. Updating `golang.org/x/net` to v0.60.0, `golang.org/x/image` to v0.45.0 and `github.com/quic-go/quic-go` to v0.59.1 cleared all seven. The final govulncheck v1.10.0 runs covered the production server, importer and tagged Azure helper. They reported zero reachable advisories. The server/importer scan also reported three advisories in required modules whose affected packages the application does not import. The production pnpm audit reported zero known vulnerabilities.

go-licenses v2.0.1 identified 26 Go dependencies across the application commands, with 18 MIT, seven BSD-3-Clause and one Apache-2.0. The Windows pnpm production inventory reported 48 package names across MIT, Apache-2.0, ISC, MPL-2.0 and BSD-3-Clause. The native Speech SDK 1.53.0 ships separate Microsoft terms, a redistribution list and third-party notices. These language-package scans cover the Go and pnpm dependency graphs. The Reader font has its own [bundled Open Font License](../../../frontend/public/assets/licenses/noto-serif-sc.txt).

## Repeat the checks

- From the repository root, run `python scripts/test-faults.py` with Docker Desktop, frontend dependencies and Playwright Chromium installed. It creates its own mock Compose project, tests database and storage failures, runs the two Reader fallback cases, and scans the actual client files and both services' logs. It removes its containers, image and volumes on exit.
- Run `bash scripts/test-db.sh` for the worker kill, idempotency, preview, rollback, storage and restore fixtures. From `backend`, run `go vet ./...` and `go test -race ./...` with FFmpeg installed for the request-policy, redaction, media and alignment tests.
- From `frontend`, run `pnpm audit --prod` and `pnpm licenses list --prod`. From the root, run `sh scripts/check-secrets.sh` for the redacted Git history scan.
- In a POSIX shell, run the following from the root to scan the Go commands using the production Speech SDK headers.

```sh
docker build --platform linux/amd64 --target speech-worker -f backend/Dockerfile -t taotale-speech-check .
docker run --rm -i taotale-speech-check sh < scripts/check-go-dependencies.sh
```
