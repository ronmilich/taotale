# M18–19 Practice sessions and results

Based on `285756f`. Both milestones use the [generated Practice contract](../../../frontend/src/api/schema.d.ts) and the [typed client](../../../frontend/src/api/client.ts). No schema, scheduling, API or runtime dependency changes.

## M18 · VP-06, VP-11, VP-12

The [session route](../../../frontend/src/routes/practice/[id].tsx) opens the saved session by ID. The [flashcard](../../../frontend/src/features/practice/Flashcard.tsx) uses the same controls for both workflows. Space reveals, 1–4 rate and U undoes an eligible review. The prompt contains no answer or reading in the DOM. Reveal displays the preloaded answer immediately and waits for the durable phase before enabling ratings. The confirmed response supplies the next attempt. End Session and browser Back offer pause, permanent End and Continue Practice.

The [controller](../../../frontend/src/features/practice/controller.ts) saves one unresolved request in tab storage before sending it. It stores the request body and key without card text, history or queue snapshots. A failed storage write leaves in-memory protection for the page lifetime. [Recovery](../../../frontend/src/features/practice/session.ts) reads the original session with the mutation key. It verifies the receipt or durable assessment evidence. If a newer version fences an unverifiable write, the learner sees current progress and a notice. With an unchanged version, only an explicit retry can resubmit the same request. Start and lost takeover responses can require explicit replay to recover authority. A new tab can take control with confirmation.

## M19 · VP-13, VP-14

The same route switches to [results](../../../frontend/src/features/practice/Results.tsx) on completion or early end, including End from the [landing page](../../../frontend/src/routes/practice/index.tsx). The server supplies effective counts, ranked historical cards and the eligible correction target. Percentages use rated initial cards or, for recovery, initial failures. Empty samples show N/A. Show all follows the server cursor in pages of up to 100 after the first five.

Reload preserves eligible final Undo for the controlling tab. Explicit navigation out of results waits for durable closure. Continue Daily Review checks the session language and its remembered Daily settings. Admission closes the old window atomically. Custom Practice opens the standard setup for that language with fresh filters. Early termination is permanent.

## Verification

[Browser journeys](../../../frontend/e2e/practice-session.spec.ts) and [setup tests](../../../frontend/e2e/practice.spec.ts) cover the UI portions of AT-05, AT-11–18, AT-20, AT-23 and the import handoff in AT-24. Use a fresh disposable database. Imported words consume the shared daily allowance when rated, even if the fixtures are subsequently deleted. The [Playwright configuration](../../../frontend/playwright.config.mjs) defaults to one worker because all browser projects share a single owner.

A separate restart check used a browser with a revealed Daily card. After restarting Gin on the same database, reloading returned the identical session, attempt UUID, phase, progress and controller epoch. Rating the recovered answer completed the session.

The [reconciliation tests](../../../frontend/src/features/practice/controller.test.ts) cover expired rating and correction receipts. In `backend/`, `go test -count=1 -v ./internal/httpapi -run '^TestPractice.*Postgres$'` passed all 27 standard PostgreSQL tests, including [AT-24](../../../backend/internal/httpapi/practice_vocabulary_integration_test.go). The opt-in million-event test was skipped. M20 performance and release verification and human UX and data-integrity sign-off remain open.

Frontend checks used the production build served by Gin and a disposable PostgreSQL 18.4 cluster. With `TAOTALE_E2E_URL` pointing at that installation, the final combined run used the default worker setting.

| Command from `frontend/` | Result |
| --- | --- |
| `pnpm exec playwright test --reporter=line --timeout=15000 practice-session.spec.ts practice.spec.ts shell.spec.ts --output=../.work/m1819/browsers import-confirm.spec.ts` | 34 passed across desktop light and tablet dark, zero skipped. Includes 200% CSS zoom for cards and results. |
| `pnpm test --run` | 15 passed |
| `pnpm check:ui`, `pnpm check:ui:test` | Passed, 7 fixtures |
| `pnpm api:check`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed |
