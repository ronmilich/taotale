# Library Item Series M4 — unified Library and cards

15 December 2026 · [Work plan](../plans/16-taotale-library-item-series-work-plan.md) · [Specification](../specifications/15-taotale-library-item-series.md)

## Discovery and navigation

`GET /api/v1/library` returns standalone items and Series by default. Items mode and substantive filters can reveal matching chapters with their parent and original chapter number. Each entry matches its own title, Topics and Favorite. Series difficulty tests actual members, including drafts. Availability, difficulty and reading status can match independently.

The [query](../../../backend/db/queries/browse.sql) sorts and pages the union with deterministic kind and UUID ties. A [repeatable-read transaction](../../../backend/internal/persistence/browse.go) loads the total, ordered keys and card fields in at most six queries. Separate Topic and member batches preserve counts. The item summary omits source text, notes and transcript timings. The existing `/items` endpoint still supports standalone candidates. Cards and details share the Series statistics and continuation calculation. No migration was needed.

The [Library](../../../frontend/src/routes/library.tsx) keeps filters and pagination in the URL. Confirmed changes refresh the active query. A failed refresh of that query keeps previous results visible with a retry. Series shortcuts recheck the suggested chapter on activation. A [read-only chapter list](../../../frontend/src/routes/series/%5BseriesId%5D.tsx) supports Open Series and parent links. Creation and management remain in M5 and contextual Reader navigation in M6.

## Duration evidence

The API uses the validated duration of the pinned recording. After releasing the database snapshot it checks the file and byte count and compares the SHA-256 digest when the file is newer than the asset record. A missing or failed recording contributes no duration. Published status and reading progress remain independent. The UI distinguishes partial duration from completely unavailable audio.

The offline integrity command runs with the API stopped and does not persist findings. Browsing does not decode audio or detect every same-size change that preserves timestamps, or an isolated change to a positive duration in the database. Full integrity checks remain necessary. [Recording tests](../../../backend/internal/persistence/browse_test.go) cover missing, truncated, modified and restored files.

## Library performance

The local PostgreSQL 17.11 installation used the [F7 fixture](../../../scripts/f7.sql) with mock speech, 1,000 published items, 100 drafts, 100 Topics and 10,000 vocabulary entries. In each language the oldest 200 items formed 20 Series of ten, leaving 350 standalone items. After `ANALYZE`, the default Mandarin page of eight had 370 eligible entries. `EXPLAIN (ANALYZE, BUFFERS)` showed sequential scans, a shared eligible set for counting and ranking, a 42 kB in-memory quicksort and a window limit of eight. PostgreSQL eliminated the unused member aggregate for this request. Planning took 1.442 ms and execution took 1.645 ms.

Using the [Library budgets](../../Q1/records/tao-47-48-quality-baseline.md), each API measurement included JSON consumption over loopback, alternating languages with five warmups and 40 samples.

| Query | API p95 (400 ms budget) |
|---|---:|
| All | 33.73 ms |
| Items | 31.98 ms |
| Series | 31.93 ms |
| Published, Advanced, Not started, title ascending | 29.45 ms |

After browser fixtures were added, seven fresh page loads per view measured time through the first card heading and two animation frames. Mandarin Library p95 was 313.7 ms for All (404 results) and 297.3 ms for Series (28 results), within 2,500 ms. These measurements cover the Library portion of the quality suite.

## Verification

The following checks passed on `codex/library-series-m0-m1`.

- Go tests and vet, sqlc vet and diff. The [PostgreSQL tests](../../../backend/internal/httpapi/browse_integration_test.go) cover AC-07–09, including independent filters, equal sort keys and UUIDs, exhausted pages and detail parity. `bash scripts/test-db.sh` passed 49 top-level tests and restore comparison. The opt-in Practice scale benchmark was skipped.
- Frontend API contract checks, typecheck, lint, UI checks, format check, production build and 24 unit tests. [Filter and progress tests](../../../frontend/src/features/library/filters.test.ts) include the unfinished 99% cap.
- Desktop and tablet Playwright coverage used an isolated Compose installation with mock speech. The [Series cases](../../../frontend/e2e/library-series.spec.ts) exercise grid and list statuses, manual changes, confirmed playback reflected on return (AC-14), navigation, deletion, unavailable audio, stale shortcuts and failed refresh. The [statistics tests](../../../backend/internal/persistence/series_test.go) and browser cases cover Start, Continue and Read again (AC-10). Regression coverage includes ordinary Library and media actions, Editor, publication and Reader.
