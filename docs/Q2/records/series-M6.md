# Library Item Series M6 — Contextual Reader navigation

15 December 2026 · [Work plan](../plans/16-taotale-library-item-series-work-plan.md) · [Specification](../specifications/15-taotale-library-item-series.md)

## Behavior

The ordinary [Reader route](../../../frontend/src/routes/items/[id]/index.tsx) uses the existing [item detail read](../../../backend/internal/persistence/library.go). Its repeatable-read transaction already loads the parent and ordered chapter references with the item. The [API contract](../../../backend/api/openapi.yaml) now requires the nullable `seriesContext` field. The [PostgreSQL contract test](../../../backend/internal/httpapi/series_contract_test.go) checks the five fields on each reference, order, neighbors, boundaries and standalone null. No extra request for Series details, new endpoint or migration was needed.

[Series navigation](../../../frontend/src/features/reader/SeriesNavigation.tsx) links to the parent and follows the immediate Previous and Next chapters. Drafts keep their position and block that direction with an explanation. Opening the picker brings the current chapter into view. The learner can use the keyboard or select any published chapter directly. The transcript ends with the next destination, a draft explanation or a Series overview link. Standalone articles omit these controls.

The Reader keeps its original chapter list and follows the displayed UUID even after a concurrent reorder or move. A new mount reads the current membership. Missing links use the ordinary recovery pages and drafts offer Continue Editing. Chapter links preserve normal browser history and carry the Library return location through the parent and revision editor. Library and Series details use the shared Start, Continue and Read again targets.

Once the Notes guard allows a change of item, the outgoing Reader releases its requests, listeners and audio and saves valid resume time for that item and recording. The incoming Reader restores its own position and keeps playback preferences. Playback starts only on request. Ending a recording updates eligible reading status and leaves the article open. [Status reconciliation](../../../frontend/src/features/library/useReadingStatus.ts) stops on disposal while requested writes retain their original item ID.

[Media retry](../../../frontend/src/features/reader/ReaderArticle.tsx) can restore timings for the same published source and recording without losing unsaved Notes, manual status or the chapter list. If the source or recording changed, the Reader keeps the original text visible and asks the learner to reload.

## Verification

| Scope | Evidence |
|---|---|
| AC-10–11 | [Library](../../../frontend/e2e/library-series.spec.ts), [details](../../../frontend/e2e/series.spec.ts) and [chapter navigation](../../../frontend/e2e/reader-series.spec.ts) cover reading shortcuts, direct links, first and last positions, drafts in both directions, a 15-chapter picker and filtered Library return. |
| AC-12–13 | Chapter tests cover all three Notes choices, separate resume positions, audio disposal, no autoplay, interrupted reads, an edit in another tab, move, detach, deleted destinations and parent, draft recovery and media retry. |
| AC-14–16 | Playback start and end, manual precedence, unchanged player across unrelated actions, card refresh, revision publication with a new recording and preserved completion. [Component tests](../../../frontend/src/features/library/ReadingStatusControl.test.tsx) cover cancellation of a late status read. Database checks include stale recording and membership changes. |

Checks on `codex/library-series-m0-m1` used disposable databases and mock speech.

- Backend `go test ./...`, `go vet ./...`, `sqlc vet` and `sqlc diff` passed. `bash scripts/test-db.sh` passed 49 top-level tests on PostgreSQL 17.11 and verified matching restore results. The optional Practice scale benchmark was skipped.
- Frontend `pnpm typecheck`, `pnpm lint`, `pnpm check:ui`, `pnpm format:check`, `pnpm api:check` and `pnpm build` passed. `pnpm test --run --maxWorkers=1` passed 28 tests in 11 files.
- `pnpm test:e2e` passed 98 cases across Reader Series, Reader, Series, Library Series, revision, vocabulary, shell, Editor and publication. These include exact source, timing, seek and vocabulary checks for Mandarin and Korean. After adding the changed-recording retry case, `pnpm test:e2e e2e/reader-series.spec.ts` passed all 18 focused cases.

Browser coverage used Chromium with desktop and emulated tablet layouts. The draft destination, failed reads, missing audio and changed recording during retry used intercepted responses. Revision publishing and deletion used the application API. Visual review covered light and dark layouts with reduced motion and checked the picker at 100% and 200% CSS zoom. Physical tablet and screen reader testing remain outside this evidence.
