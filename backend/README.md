# TaoTale backend

The Go/Gin service and PostgreSQL run in Docker Compose. The API publishes to `127.0.0.1`. The API reaches PostgreSQL as `db:5432` on the Compose network. Use `docker compose exec db psql -U taotale -d taotale` for local SQL access.

## Library Item Series

Use the [OpenAPI schemas](api/openapi.yaml) under `/api/v1`. `GET /library?languageCode=zh-CN` returns the combined, paged Library. `GET /items` retains its item-only response and supports `standaloneOnly=true` for association.

| Resource | Operations |
| --- | --- |
| `/series`, `/series/{seriesId}` | GET collection or detail, POST to create, PATCH metadata or DELETE with the expected version. Deletion preserves all items. |
| `/series/{seriesId}/favorite`, `/series/{seriesId}/items`, `/series/{seriesId}/order` | PUT Favorite, POST ordered append, PUT complete permutation. |
| `/items/{itemId}/series`, `/items/{itemId}/reading-status` | PUT expected membership and versions to move or detach. PUT manual status or an automatic transition tied to the active asset. |
| `/import/library` | POST one UTF-8 JSON object, at most 1,000,000 bytes, with a UUID `Idempotency-Key`. The exact bytes replay the original counts for 24 hours. |

Migrations 0015 and 0016 run forward at startup. See the [upgrade and paired restore rehearsal](../docs/Q2/records/series-M8.md) before changing a populated installation.

## Run locally

From [infra](../infra), copy `.env.example` to the gitignored `.env` on first setup. Set `POSTGRES_PASSWORD` to a generated local password before starting PostgreSQL. Keep that value for subsequent starts with the same database volume. PostgreSQL reads it when it initializes a fresh volume. Set `PORT` to choose the API's host port (default 8080).

```sh
docker compose up --build --wait
```

Open `http://127.0.0.1:8080/health/live` to check the process or `/health/ready` to check the database connection and writable media directory. Both routes are also available under `/api/v1`. The response contract is in [api/openapi.yaml](api/openapi.yaml).

Open `http://127.0.0.1:8080/library` for the production client. Compose builds the client and Gin serves its files from the same origin as the API. For a standalone backend, set `SERVE_FRONTEND_DIST` to the absolute path of `frontend/dist/client`. App routes use the SPA fallback on refresh. Missing API routes return JSON errors.

## Azure Speech

The optional Linux amd64 Speech image uses the pinned native SDK. Set `TAOTALE_BACKEND_TARGET=speech-runtime` and provide `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` to the backend via the local Compose environment, then run `docker compose up -d --build` from `infra/`. The standard image supports the Library and Reader without Azure credentials.

The Speech image includes FFmpeg for measuring decoded MP3 duration. To replay the existing TAO-03 captures, set `TAOTALE_AZURE_REPLAY_DIR` to the local evidence directory and run `go test -run TestTAO03Replay -v ./internal/alignment` from `backend/` with FFmpeg on your path. Replay reads the captured audio and events offline.

`GET /api/v1/tts/voices?languageCode=zh-CN` or `?languageCode=ko-KR` lists the verified voice and supported rates for the requested language. The endpoint uses the local allowlist and makes no Azure requests. It returns `503 TTS_UNAVAILABLE` when the provider lacks credentials or its native worker. Automated tests use the deterministic mock and offline worker fixtures.

Standalone Go runs default to `127.0.0.1:8080`. Compose binds the Go process to the private address of its `api` service and publishes the host port on loopback. Every request must use a loopback Host. For a write with an Origin header, the origin must match the request's HTTP origin or the optional `TAOTALE_DEV_ORIGIN` in `infra/.env` (for example, `http://localhost:3000`). Configure it only when the local dev proxy uses a different Host. The normal Vite proxy preserves the browser's Host.

API logs contain the server-generated request ID, method, route template, status and duration. JSON handlers use the shared decoder for one UTF-8 object up to 100 KiB with known fields. Readiness verifies the exact migration history and writable media root. A readiness failure returns a sanitized `503 SERVICE_UNAVAILABLE` envelope with the same request ID as the response header.

## Schema and seeds

The API applies pending migrations and ensures the local owner, two learning languages and eight default Topics exist before opening its HTTP listener. Startup serializes migration and seeding in one PostgreSQL transaction. Renames and recolors survive subsequent starts.

Add a numbered SQL file to `db/migrations/` for schema changes. Keep applied SQL immutable because each version is recorded with its SHA-256 checksum. Downgrading to a binary that expects an older schema fails startup. Preserve a paired backup before upgrades.

From the repository root, use `sh scripts/sqlc.sh generate` to regenerate the pgx/v5 query package and `sh scripts/sqlc.sh diff` to check for drift. Run `bash scripts/test-db.sh` to exercise migration, seeding and SQL-only dump/restore in disposable PostgreSQL containers.

Saved-draft generation admits at most two active jobs and 60 jobs per owner in a rolling hour. Set `TTS_MAX_CONCURRENT_GENERATIONS` and `TTS_MAX_GENERATIONS_PER_HOUR` to positive integers to change those defaults. Each receipt is replayable for 24 hours. Expired keys remain reserved.

The API process runs the generation worker. A claimed job records its start and a heartbeat every five seconds. Before reporting `READY`, the worker decodes the staged MP3 with FFmpeg, checks segment alignment, and durably links the validated file under `audio/{audioAssetId}.mp3`. Staging and audio directories must share a filesystem that supports hard links. The asset metadata and completed generation commit together.

Startup acquires a PostgreSQL session lock before recovery. It records existing `PENDING` and `PROCESSING` jobs as `FAILED / GENERATION_INTERRUPTED` and runs the first bounded media cleanup pass before serving requests. The original key still identifies the interrupted attempt. A deliberate retry requires a new key.

PostgreSQL 17.11 stores data in the `taotale-backend_postgres` named volume. The API runs as UID 10001 and initializes its absolute `MEDIA_ROOT` at `/var/lib/taotale/media` in the `taotale-backend_media` named volume. The root, `staging/`, `temporary/audio/`, `audio/`, `temporary/images/`, and `images/` use owner-only directory permissions (`0700`).

Use `docker compose logs api` to inspect the service. Use `docker compose stop` to stop it, or `docker compose down` to remove containers while keeping both volumes. Never use `docker compose down -v` for routine shutdown. It deletes the database and media volumes.

## Media cleanup and integrity

The backend runs a cleanup pass at startup and every hour. Set `CLEANUP_INTERVAL` in the Compose environment to change the interval (for example, `30m`). Each pass collects up to 64 rows per cleanup operation and examines up to 64 entries in each managed media directory. Scans resume on the next pass. Interrupted file removals are retried as orphans.

Cleanup reclaims expired unclaimed previews, unused covers and superseded recordings. It retains active recordings, revision bases, the latest surviving output for each draft or revision, and unexpired uploads and previews. File leases protect uploads, generation and open streams through completion. Historical generation outcomes and idempotency keys remain available after superseded bytes are released.

To check a volume, run these commands from the `infra` directory with PostgreSQL running. The checker opens a read-only database snapshot and holds the worker leadership lock throughout the scan.

```sh
docker compose stop api
docker compose run --rm --no-deps api -check-integrity
docker compose start api
```

The check reports missing files, size or checksum mismatches, MP3 decoding or duration errors, and orphan files. Each finding includes the asset ID or relative orphan key. A clean check exits zero. Findings or an incomplete check exit nonzero. New recordings and covers have SHA-256 digests. Files created before migration 10 report `CHECKSUM_UNRECORDED` because their original digest is unknown. Their size and applicable duration checks still run.

Paired backup and restore use the same read-only scan. A missing file, wrong size, recorded checksum mismatch, or decoding or duration error blocks verification. Orphan files and pre-migration files without a recorded digest are reported. The paired media archive carries a SHA-256 checksum for every file, including those files. [Windows backup and restore](../README.md#back-up-and-restore-on-windows)
