# M17 Practice landing and Custom setup

Implemented against `d8292d7` for VP-02, VP-04, VP-05 and VP-10 through VP-12. The [sidebar](../../../frontend/src/components/Shell.tsx) and [Vocabulary header](../../../frontend/src/routes/vocabulary.tsx) both open [Practice](../../../frontend/src/routes/practice/index.tsx) at `/practice`. The active language comes from preferences. Neither link carries a query, selection or vocabulary scope.

## Setup

The [setup controls](../../../frontend/src/features/practice/) remember direction and size separately for each language and workflow. New combinations start with Recognition and 30 cards. Custom opens with Learning status, unrestricted Topics and Library items, and no minimum failure count. A language change or reopening Custom clears those filters. Only direction and size go into local storage.

The [API client](../../../frontend/src/api/client.ts) uses the existing Practice contract. Daily counts come from the summary. Custom sends the selected filters to preview and shows the server's matching entries, eligible cards and planned initial size. Changing the request invalidates the previous counts immediately. Start requires a current, nonempty selection and no unfinished session. The server recomputes eligibility at admission. A rejected selection refreshes counts, and a lost Start response can be retried on the page with the same session ID, configuration and idempotency key.

The unfinished session always shows its own language, workflow, initial progress and pending retries. Control is scoped to the tab and server epoch. Transfer and permanent End require explicit confirmation. Start and Resume open `/practice/:id`, which loads the confirmed prompt and supports Save & Exit. Reveal, rating, Undo and full interruption recovery belong to M18. M19 adds results after End. Human UX sign-off remains open.

## Verification

Used a production client build served by Gin with a disposable PostgreSQL database. The [Practice tests](../../../frontend/e2e/practice.spec.ts) exercise the M17 portions of AT-01, AT-03, AT-04, AT-07 and AT-11. Real requests cover Vocabulary handoff, preference isolation, Topic and Library references, Mixed counts, minimum failures, stale selection after deletion, Daily and Custom admission, pause, cross-language Resume, takeover and permanent End. Fault tests inject failed reads, delayed previews and a dropped response after a real successful Start. Separate fixtures distinguish the two empty states.

Commands ran from `frontend/` with `TAOTALE_E2E_URL` set to the test server. A single worker keeps the two browser projects from competing for the same owner's session.

| Check | Result |
|---|---|
| `pnpm exec playwright test practice.spec.ts shell.spec.ts --workers=1 --timeout=15000 --reporter=line` | 18 passed across desktop light and tablet dark, zero skipped |
| `pnpm exec playwright test vocabulary.spec.ts --grep "browses vocabulary" --workers=1 --reporter=line` | 2 passed |
| `pnpm test --run` | 13 passed |
| `pnpm check:ui` and `pnpm check:ui:test` | Passed, 7 fixtures |
| `pnpm api:check`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed |
