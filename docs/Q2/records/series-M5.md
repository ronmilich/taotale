# Library Item Series M5 — Series details and management

15 December 2026 · [Work plan](../plans/16-taotale-library-item-series-work-plan.md) · [Specification](../specifications/15-taotale-library-item-series.md)

## Behavior

The Library Create control keeps the New article shortcut and offers New Item and New Series. [One metadata dialog](../../../frontend/src/features/series/SeriesMetadataDialog.tsx) supports creation and editing. It reuses the existing cover uploader, Topic picker and text limits. Language defaults to the active Library language and becomes read-only after creation. A version conflict shows the latest details, retains the learner's input and requires explicit reapplication of changed fields.

The [details page](../../../frontend/src/features/series/SeriesDetailsPage.tsx) reads the stored language and ordered chapter summaries in one request. It shares progress, difficulty, Favorite, reading status and reading shortcuts with the Library. Empty and draft-only Series offer preparation actions. Management is local to the page. Entering and leaving it have no persistence effect. Deletion requires the displayed version and a new confirmation after a conflict.

The [Editor](../../../frontend/src/features/editor/DraftEditor.tsx) sends the intended parent on first save or direct publication, including publication recovery with the original key. The Series fixes the initial language. If the parent disappears, the input stays in the Editor and the learner can explicitly continue as a standalone item. Saved item menus in the Library and Editor use the same membership operations as chapter management. The Editor refreshes membership separately to preserve unsaved text.

The [candidate picker](../../../frontend/src/features/series/Candidates.tsx) uses language-scoped searches and standalone item pages. Selections survive page and query changes. One request appends the selected IDs in click order. After a rejected batch, the dialog refreshes both the parent and the choices and keeps the selection available for correction.

The [reorder handle](../../../frontend/src/features/series/useReorder.ts) uses native pointer capture, a drag threshold, keyboard pickup and placement, and two taps or clicks. It announces positions and reserves space for feedback so targets stay still. A changed drop submits the complete order once, blocks conflicting actions and displays the proposed sequence until confirmation. On error it restores the previous sequence and reads the authoritative version before allowing another attempt. Chromium can omit a compatibility click immediately after a drag, so touch placement handles pointer release and ignores a duplicate click.

M5 uses the existing [M2 transactions](series-M2.md) and [M4 projections](series-M4.md). No migration, new runtime dependency or API contract change was needed. Contextual Reader navigation remains in M6.

## Verification

| Scope | Evidence |
|---|---|
| AC-01–02 | [Browser tests](../../../frontend/e2e/series.spec.ts) cover metadata validation, dirty cancellation, language, cover, Topics, concurrent editing, draft creation, direct publication without a placeholder and deleted-parent recovery. |
| AC-03–06 | Selection across pages and searches, rejected batch and correction, move, detach, add, member deletion, stale Series deletion, updated count, surviving standalone content and filtered return. |
| AC-08–10 | Draft guidance, direct access after a draft, independent Favorite and reading status, progress and shared continuation with the [Library tests](../../../frontend/e2e/library-series.spec.ts). |
| AC-04, AC-28 | Mouse and emulated touch drag, tap and click placement, keyboard, focus, Escape, invalid and unchanged drops, pending write exclusion, version conflicts, failed requests and lost responses. [Component tests](../../../frontend/src/features/series/Candidates.test.tsx) cover candidate retry, late responses, source exclusion and immutable order changes. |

Checks on `codex/library-series-m0-m1` used the frontend workspace and a disposable Compose installation with mock speech.

- `pnpm typecheck`, `pnpm lint`, `pnpm check:ui`, `pnpm format:check`, `pnpm api:check` and `pnpm build` passed.
- `pnpm test --run --maxWorkers=1` passed 27 tests in 11 files. A concurrent run had reported 8.4 ms against the 8 ms Solid diagnostic threshold in the existing Favorite test. The threshold was unchanged.
- `pnpm test:e2e` passed 82 desktop and tablet cases across Series, Library Series, Library, Library media, Editor, publication, Reader and shell. After the last focus and menu refinements, `pnpm test:e2e e2e/series.spec.ts e2e/library-series.spec.ts` passed all 26 cases again with the additional Read again assertion.

Chromium review covered desktop light and tablet dark layouts with reduced motion. The management view and metadata and item dialogs had no horizontal overflow at 200% CSS zoom. Touch checks used Chromium input emulation. Physical tablet and screen reader testing remain outside this automated evidence.
