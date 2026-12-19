# Library Item Series M3 — item reading status

15 December 2026 · [Work plan](../plans/16-taotale-library-item-series-work-plan.md) · [Specification](../specifications/15-taotale-library-item-series.md)

## Behavior

`PUT /api/v1/items/{itemId}/reading-status` accepts reversible manual choices for published items, including those with missing audio. Drafts return `409 INVALID_ITEM_STATE`. The [conditional update](../../../backend/db/queries/reading_status.sql) checks the owner, current audio asset and allowed forward transition for automatic writes. If the update affects no rows, a fresh read returns the confirmed state or identifies a draft or missing item. Status changes leave content version and timestamps alone. M1 already initializes first publication and preserves status on revision. No migration was needed.

The ordinary Reader reports the first clock advance and native playback end. The [status control](../../../frontend/src/features/library/ReadingStatusControl.tsx) keeps the last confirmed value visible. A manual choice waits for any active request and suppresses further automatic changes until the Reader remounts. Across tabs, automatic writes still check the current asset and status. There is no global manual priority.

For uncertain outcomes the [client](../../../frontend/src/features/library/useReadingStatus.ts) reads the latest item and updates only the status. It offers a status check if that read fails and an explicit retry if the intended change still applies. This leaves the mounted audio and transcript intact.

## Verification

| Scope | Evidence |
|---|---|
| AC-14 | [Playback tests](../../../frontend/src/features/reader/playback.test.ts) and [Reader browser tests](../../../frontend/e2e/reader.spec.ts) cover open, restore, paused seeks, first advance, end and replay. [Direct publication](../../../backend/internal/httpapi/previews_integration_test.go) and saved publication start at `new`. |
| AC-15 | [Component tests](../../../frontend/src/features/library/ReadingStatusControl.test.tsx) cover delayed writes, manual precedence, failure, reconciliation and stale retries. Reader tests exercise keyboard focus, silent completion, reset without a remount and reactivation on reload. [PostgreSQL tests](../../../backend/internal/httpapi/revisions_integration_test.go) race start and completion and reject obsolete recording events. |
| AC-16 | Revision tests preserve completion across metadata, Favorite, source, rate and asset changes. [Series lifecycle tests](../../../backend/internal/httpapi/series_integration_test.go) check malformed requests, draft rejection and unchanged item state through append, reorder, move, detach and Series deletion. |

The following checks passed on `codex/library-series-m0-m1`.

- Go 1.27.4 with the workspace FFmpeg on PATH ran `go test ./...` and `go vet ./...`. The initial run without that FFmpeg failed the MP3 integrity test. sqlc 1.31.1 passed `vet` and `diff` after generation.
- `bash scripts/test-db.sh` passed 48 top-level tests and the restore comparison on disposable PostgreSQL 17.11. It skipped the opt-in Practice scale benchmark.
- `pnpm api:check`, `pnpm typecheck`, `pnpm check:ui`, `pnpm format:check`, `pnpm lint`, `pnpm build` and `pnpm test --run` passed, with 22 tests in nine files.
- `pnpm test:e2e e2e/reader.spec.ts` passed 22 desktop and tablet cases against an isolated Compose installation with mock speech.

The M3 exit gate covers the backend and ordinary Reader. Library card propagation follows in M4, chapter rows in M5 and contextual Reader navigation in M6.
