# 16 — TaoTale Q2 implementation work plan

**Date:** 2026-12-10  
**Status:** Proposed engineering roadmap; no implementation or test pass is claimed.  
**Scope:** Q2 Feature 01 — Vocabulary Import via JSON (VI-01–08); Feature 02 — Vocabulary Practice & Spaced Repetition (VP-01–16).

For M00–M06 implementation evidence, the owner’s VI-03 reading decision, and baseline test results, see the [repository audit and import contract review](../records/M00-M01-integration.md).

The [M07 Import release report](../records/M07-import-release.md) records the Gate B acceptance results, benchmark, upgrade and restore evidence, and outstanding human sign-off.

The [M08 FSRS-6 parity report](../records/M08-fsrs-parity.md) records the verified Go dependency, replay format, reference vectors and installation calendar policy.

The [M09 Practice schema and API report](../records/M09-practice-contract.md) records revision 14, the 14 planned operations, receipt and fencing rules, and migration evidence.

M10 implements the Daily summary and Custom preview. Session admission can call `Library.SelectInitial` inside its transaction to recompute the ordered cards. Set `TAOTALE_PRACTICE_TIMEZONE` to the installation’s IANA zone for the daily reset. It defaults to UTC. The [ordering tests](../../../backend/internal/practice/selection_test.go) and [PostgreSQL integration tests](../../../backend/internal/httpapi/practice_integration_test.go) cover selection, corrected history, DST, stale previews and all 20,000 directions of a 10,000-entry fixture.

M11 provides the [in-memory repetition queue](../../../backend/internal/practice/queue.go) for both workflows. It accepts the ordered M10 selection, keeps the same attempt UUID across restore, and preserves initial and retry assessments separately. The [queue tests](../../../backend/internal/practice/queue_test.go) exercise Mixed spacing, exclusions, retry limits, and deterministic continuation from a checkpoint.

M12 implements the eight practice session lifecycle operations. Admission fixes the initial card order and closes the preceding final Undo window in the same transaction. The [lifecycle report](../records/M12-practice-lifecycle.md) describes how clients recover after a lost response, how control transfers between tabs, and which restart and concurrency checks passed.

M13 implements durable reveal and atomic rating. The [rating report](../records/M13-practice-reviews.md) covers the queue and memory updates, receipt recovery after expiry, rollback tests and backend restart checks.

M14 implements single-level Undo and corrected ratings. The [correction report](../records/M14-practice-undo.md) describes the eligibility window, restored memory and queue, audit history, recovery after receipt expiry and PostgreSQL checks.

M15 connects Vocabulary and Import writes to the Practice queue. The [integration report](../records/M15-practice-vocabulary.md) covers the shared transaction, edit and deletion races, and the real importer acceptance test.

M16 implements session results and reusable longitudinal statistics. The [results report](../records/M16-practice-results.md) covers the calculations, reporting periods, difficult-card pagination and million-review fixture.

M17 adds the Practice landing page, Daily Review and Custom setup, and cross-language session controls. The [setup report](../records/M17-practice-setup.md) records the browser checks and the handoff to focused practice.

## 1. Strategy and constraints

Release Import independently first; build Practice on the same vocabulary identity, shared mutation boundaries and existing local architecture. Validate FSRS early in an isolated spike (can run alongside Import after the audit), but do not ship speculative Practice schema or UI in the Import release. Keep Go/Gin, PostgreSQL/pgx/sqlc, OpenAPI 3.1, SolidJS/TypeScript, existing UI library, local single-owner deployment. No new infrastructure, duplicate vocabulary stores, or unapproved runtime dependencies. The FSRS dependency is subject to its explicit approval/validation gate.

The two provided specs are normative: `taotale-q2-01-vocabulary-import.md` (VI), `15-taotale-q2-vocabulary-practice-final-specification.md` (VP). VP Part II is the consolidated contract; resolve ambiguity using the locked decision register and latest owner approval. Project docs 01–14 continue to govern baseline architecture. This plan does not amend approved behavior.

### Reconciliation of the two features

The previously missing Feature 1 specification is now supplied. Its document-level contract resolves the following, subject to actual repository verification:

- Import creates new entries as LEARNING, not ACQUIRED. Existing duplicate updates preserve status, identity, references and SRS history. Practice tests for Acquired words must use ordinary status changes or existing Acquired fixtures, not an unsupported import status property.
- Missing meaning is valid for Import but excludes the word from Practice until corrected; missing reading alone does not exclude it.
- Import permits a valid selected subset, but the confirmed selected batch is atomic. No candidate, execution, audit, receipt or other import-attributable DB write before explicit confirmation.
- Existing duplicate word identity cannot be edited through Import. A changed meaning invalidates outstanding Practice attempts in the same transaction; preserve previously committed history and memory. Reading/note/Topic-only edits do not invalidate attempts. Explicit null meaning follows the same rule.
- New imports do not create practice_cards, review_events, session cards or introduction counts. They become candidates through ordinary selection at the next session start. Existing active selection never expands. New entries are synced against existing texts only using verified existing matching capability, independently of Practice.
- Feature 1 synchronization retry must never repeat vocabulary persistence or alter practice state.

## 2. Model and effort policy

Model recommendations assume a Codex/OpenAI coding agent. Reasoning effort is distinct from estimated engineering size. Sol = GPT-6.2 Sol (`gpt-6.2-sol`); Astra = GPT-6.2 Astra (`gpt-6.2-astra`); Luna = GPT-6 Luna (`gpt-6-luna`). Medium/high/xhigh refer to reasoning effort. Model availability depends on the coding environment. Engineering size S/M/L/XL is relative, not a time promise or measured estimate. Use Astra for high-risk decisions and correctness, Sol for bounded implementation, Luna for mechanical work. Extra High is reserved for the hardest tasks, not every test or UI edit.

Current OpenAI guidance: https://developers.openai.com/api/docs/guides/model-selection and https://developers.openai.com/api/docs/models (checked 2026-12-10).

## 3. Milestone register

| ID | Milestone | Depends on | Model | Reasoning | Size |
|---|---|---|---|---|---|
| M00 | Repository and integration audit | — | Astra | High | M |
| M01 | Import contract and shared vocabulary validation | M00 | Astra | High | M |
| M02 | Read-only import preview | M01 | Sol | High | M |
| M03 | Atomic import confirmation and idempotency | M02 | Astra | Extra High | L |
| M04 | Post-commit sync and recovery | M03 | Astra | High | L |
| M05 | Import Center and editable review | M02 | Sol | High | L |
| M06 | Confirm/results UI and integration | M03–05 | Sol | High | M |
| M07 | Import acceptance and release | M06 | Astra | High | M |
| M08 | FSRS-6 feasibility and reference adapter | M00 | Astra | Extra High | L |
| M09 | Practice physical schema and API contract | M07, M08 | Astra | High | L |
| M10 | Selection, daily allowance and Mixed ordering | M09 | Astra | High | L |
| M11 | Pure repetition engine | M09 | Astra | High | L |
| M12 | Durable session lifecycle and fencing | M10–11 | Astra | Extra High | L |
| M13 | Atomic reveal/rate and receipt recovery | M12 | Astra | Extra High | XL |
| M14 | Undo and correction | M13 | Astra | Extra High | XL |
| M15 | Vocabulary/import mutation integration | M14, M07 | Astra | Extra High | L |
| M16 | Results and longitudinal metrics | M14–15 | Astra | High | L |
| M17 | Practice landing and Custom setup | M10, M12 | Sol | High | M |
| M18 | Focused practice and recovery UI | M14–15, M17 | Sol | High | L |
| M19 | Results UI and continuation | M16, M18 | Sol | Medium | M |
| M20 | Integrated quality, performance and release | M15–19 | Astra | Extra High | XL |

M08 may run in parallel with M01–07 as an isolated spike. M05 can start once preview contract stabilizes; M10/M11 can proceed separately after M09; M17 can use stable summary/preview/start contracts while M13–16 are implemented. Avoid concurrent agents editing shared SQL, OpenAPI or mutation code without coordination. The import release is not blocked by the FSRS spike. All milestone completion requires actual tests and review.

## 4. Milestone implementation cards

### M00 — Repository and integration audit
**Model:** Astra / High. **Dependencies:** none. **Size:** M.

- Inspect actual current code, SQL/migrations, vocabulary normalization, language and reading validators, CRUD/bulk mutations, Topic limits, matcher scope, worker/idempotency infrastructure, UI package APIs and existing tests. Record commit and baseline test outcomes.
- Reconcile both specs as in §1; map current paths and missing dependencies. Identify a shared transaction-bound vocabulary mutation boundary that both Import and future Practice can use; avoid broad generic abstractions.
- Plan content revision strategy (word/meaning changes only), coordination/lock ordering, and integration cases. Protect existing data; create disposable populated DB fixture.
- **Exit:** repository evidence, dependency/decision ledger, integration contract, baseline tests and safe test environment. Any conflict with approved scope goes to owner. No speculative code changes required.
- **Trace:** VI-08, VI §12; VP-15, VP-16.33, Part II §§11,13,16.

### M01 — Import contract and shared vocabulary validation
**Model:** Astra / High. **Dependencies:** M00. **Size:** M.

- Define import-specific OpenAPI preview/confirm/sync-retry operations, typed errors, row IDs and snapshots, presence-aware DTOs (omission vs explicit null vs value), limits (500 rows/1,000,000 UTF-8 bytes plus bounded envelope). Generate types from canonical contract.
- Reuse actual validation/normalization and transaction-bound vocabulary helpers. Design snapshot concurrency policy for metadata independent of status/SRS changes. Define durable execution and replay policy, including sync status retrieval and receipt recovery.
- **Exit:** approved OpenAPI/DTO design, round-trip presence tests, exact multibyte/body-boundary fixtures, no unrelated API limit changes. Physical migration design reviewed before confirm implementation.
- **Trace:** VI-01–03, VI-06/08; VI-AC04/05/07/08/13.

### M02 — Read-only import preview
**Model:** Sol / High. **Dependencies:** M01. **Size:** M.

- Implement bounded strict parsing, structural errors, per-entry validation, read-only language/owner-scoped batch lookup, internal and database duplicate classification, stable row identity, metadata snapshots and collision groups.
- Ensure both collision facts coexist and invalid rows remain visible. Reuse same validation rules for later confirm.
- **Exit:** preview route works with real PostgreSQL; demonstrate zero import-attributable writes (including audit/jobs/receipts) and safe duplicate classification. 500/501-row and exact byte-boundary tests.
- **Trace:** VI-03/04/06/08; VI-AC01/04–09.

### M03 — Atomic import confirmation and idempotency
**Model:** Astra / Extra High. **Dependencies:** M02. **Size:** L.

- Add reviewed durable import execution migration and transaction-bound sqlc writes; no staging. Revalidate selected rows, expected actions/identity and metadata snapshots, ownership, Topic append opt-in/limits and normalized uniqueness.
- Patch only supplied metadata; preserve status, ID, references, original word and SRS fields. Persist new LEARNING words, associations, idempotency result and pending sync work atomically. Same key + same intent replays; changed intent conflicts; unknown outcome recovery uses original key.
- **Exit:** forced rollback at each critical stage; concurrent same-key and identity conflict tests; metadata races reject safely while status-only races preserve status; no sync admission on rollback. Use actual PostgreSQL, not only mocks.
- **Trace:** VI-02/03/05/06/08; VI-AC02–06/10–14.

### M04 — Post-commit sync and recovery
**Model:** Astra / High. **Dependencies:** M03. **Size:** L.

- Adapt existing matcher to committed new IDs only; no new algorithm. Recover durable pending work after restart, bound retries and concurrency, preserve manual references/provenance, skip deleted entries safely. Surface unsupported languages and true sync counts.
- Integrate status/retry operations; updates-only never sync; failed sync leaves vocabulary saved. Recover without duplicate references or reapplying metadata.
- **Exit:** crash/retry tests and new-ID-only assertions, including unsupported matching and partial failure. Confirm replay returns authoritative outcome/current sync state.
- **Trace:** VI-01/06/08; VI-AC14–16.

### M05 — Import Center and editable review
**Model:** Sol / High. **Dependencies:** M02. **Size:** L.

- `/import` with vocabulary paste/file input, active language, examples, language-aware AI prompt, limits, lightweight syntax highlighting and dirty guards. Library item import is future-only, not a working workflow.
- Ephemeral Solid state; searchable/filterable review with invalid rows, safe defaults, mutually exclusive internal duplicates, bulk selection, omission/null/value editor, comparison, re-preview on edits, Topic assignment and explicit existing-entry opt-in. Preserve UI package boundary.
- **Exit:** safe selection, edits, language switch, discard and keyboard/tablet workflows; zero writes before confirm even when navigating or refreshing.
- **Trace:** VI-03–07; VI-AC01/04/06–10/18/19.

### M06 — Confirm/results UI and integration
**Model:** Sol / High. **Dependencies:** M03–05. **Size:** M.

- Wire explicit Import N words, selected counts, pending protection, same-intent recovery, conflict re-preview and retained review on failure. Distinguish vocabulary persistence from sync; real result counts, Retry synchronization, View vocabulary and Import another.
- **Exit:** actual end-to-end create/update/skip flow and lost-response recovery; no misleading discard during pending confirm, no duplicate write, no fake counts.
- **Trace:** VI-02/06–08; VI-AC11–19.

### M07 — Import acceptance and release
**Model:** Astra / High. **Dependencies:** M06. **Size:** M.

- Independently review and execute VI-AC01–19, real PostgreSQL/Gin/OpenAPI and browser tests, 500-entry benchmark, Unicode and concurrency edge cases, navigation/accessibility, migration and backup/restore. Record actual performance and failures; no new performance threshold assumed.
- **Exit:** all critical invariants and acceptance criteria pass; release report includes commit/schema/API/UI versions, commands, evidence, issues; independently usable Import release. No Practice schema/state or enrollment added just for Import.

### M08 — FSRS-6 feasibility and reference adapter
**Model:** Astra / Extra High. **Dependencies:** M00. **Size:** L. Can run independently as an early spike.

- Validate proposed Go dependency, exact module/tag/license and trusted FSRS-6 reference vectors. Fixed 0.90 desired retention, published defaults, short-term behavior, no fuzz or library-driven steps, whole-day 1–36,500 interval and serialization.
- Prove first review, same-day/early/repeated reviews, invalid numerics/clock rollback, elapsed duration, rounding, due-time and parameter identity. Decide explicit IANA timezone/day reset/change policy; use deterministic fake clock and DST fixtures.
- **Exit:** parity report, pinned verified dependency, pure adapter and deterministic vectors. Failure blocks Practice release; no substitute algorithm without owner decision. Do not guess numerical golden outputs.
- **Trace:** VP-07/08/09/14/15; AT-06/08/19.

### M09 — Practice physical schema and API contract
**Model:** Astra / High. **Dependencies:** M07, M08. **Size:** L.

- Author reviewed migrations for exactly five new primary tables: practice_cards, practice_sessions, practice_session_cards, review_events, practice_mutations. Add needed content revision mechanism, constraints, historical UUID retention, indexes, owner/language scope, one unfinished session per owner, durable start IDs, monotonic version and controller fence. No attempts table or eager memory backfill.
- Define canonical OpenAPI for all Practice operations before handlers/code generation; typed errors, DTOs, receipt retention/reconciliation, bounded All retrieval and response structure.
- **Exit:** migration succeeds on empty and populated disposable DB; preserves IDs/status/references/media; no synthetic memory/review rows; SQL and API design reviewed, codegen reproducible; receipt retention policy documented.
- **Trace:** VP-15/16; AT-02/13/14/22/23.

### M10 — Selection, daily allowance and Mixed ordering
**Model:** Astra / High. **Dependencies:** M09. **Size:** L.

- Build set-based queries and pure ordering logic: usable word + meaning, language isolation, independent directions, status/Topic/Library/failure filters, distinct word/card counts. Daily due-before-new, due retrievability ordering, Learning-only new, Acquired due included, 10 first effective directions/day/language across workflows. Custom due/new/future order; Mixed best-effort three intervening initial cards, no lost cards.
- Sizes 10/30/50/100/All; default 30 Recognition; preview read-only, Start recomputes. Exact counts, no hidden All cap.
- **Exit:** deterministic fixtures and integration tests for OR/AND, overlaps, direction-aware failures, DST, due boundary, insufficient/empty selection, no premature introductions. Summary/preview implementation tested.
- **Trace:** VP-02–05/08/10; AT-02–04/07–09/21.

### M11 — Pure repetition engine
**Model:** Astra / High. **Dependencies:** M09. **Size:** L.

- Deterministic queue with stable attempt identity, only Again failure, two retries/card and N extra/session; first retry before second when feasible; second retries after initial coverage; other-entry spacing target three, minimum one, opposite exposure resets gap. No waits, no backfill, exclusions separate from failures, immutable initial N.
- **Exit:** property tests for budgets, spacing, termination and deterministic serialize/restore; single-card failure, all Again, impossible Mixed spacing and excluded initial cases. No database orchestration in pure engine.
- **Trace:** VP-08/09/12; AT-09/10/11/17.

### M12 — Durable session lifecycle and fencing
**Model:** Astra / Extra High. **Dependencies:** M10–11. **Size:** L.

- Implement atomic Start with fixed ordered selection; current/read, pause/resume/end, takeover and close-results. Persist prompt/revealed phase support, session config/queue/attempt identity, monotonic versions, controller authority. Enforce global single unfinished session, permanent manual end and no expiry.
- Durable start identity after receipt expiry; define exact reconciliation of stale/uncertain requests; no blind replay or implicit offline writes. Close prior final Undo on new admission atomically.
- **Exit:** two-tab and cross-language admission, backend restart, original selection recovery and stale controller rejection; stable replay after completion; SQL constraints and fault tests.
- **Trace:** VP-12/15; AT-04/11/13/14/22/23.

### M13 — Atomic reveal/rate and receipt recovery
**Model:** Astra / Extra High. **Dependencies:** M12. **Size:** XL. Split into separate PRs for durable reveal, rating transaction, and uncertain-outcome recovery.

- Reveal durably closes prior Undo; rating requires correct phase, current attempt/version/controller and content revision. One transaction applies validated FSRS, combined review event, lazy independent memory, effective introduction, queue/progress, Undo checkpoint, next state and receipt.
- Original server-authoritative time; rating returns confirmed next card without extra fetch. Known failures rollback; lost-response recovery and expired receipt fencing cover every mutation; no stale current-state response masquerading as truth.
- **Exit:** real DB fault injection at every write stage, duplicate requests, key reuse, old versions, wrong phase, cross-direction isolation, restart, introduction and retry conservation. All changes atomic.
- **Trace:** VP-03/06–09/11/12/15; AT-02/05/06/08/11–14/23.

### M14 — Undo and correction
**Model:** Astra / Extra High. **Dependencies:** M13. **Size:** XL.

- Restore last eligible same revealed attempt and original time, previous memory or absent state, counters/queue/introduction and corrected effective event while preserving immutable original rating and revision lineage. Monotonic version never restored. Support immediate final completion correction, close on next reveal/results exit/new session; never silently reopen manual early end.
- Handle lost response, duplicate old rating, controller takeover, receipt expiry and edits/deletion during correction. Resolve documented ambiguity with owner if behavior would change locked policy.
- **Exit:** first/retry/final Undo and re-rate tests, memory deletion on first-rating Undo, allowance restoration, audit lineage, replay after Undo, no second unfinished session, correct durable result state.
- **Trace:** VP-11–15; AT-08/13–17/22.

### M15 — Vocabulary/import mutation integration
**Model:** Astra / Extra High. **Dependencies:** M14, M07. **Size:** L.

- Connect shared transaction-bound mutation boundary to ordinary edit/delete/bulk operations and selected import updates. Content changes invalidate remaining attempts, not confirmed history; delete removes live memory and retains historical identities. Race-safe locks with rate/Undo; no backfill; new imports stay out of fixed session selection.
- Use existing canonical Vocabulary data for lazy candidate selection, refresh counts after commits, preserve SRS and status on updates. Verify missing meaning vs optional reading, same-language scope, sync retry isolation and recreated UUIDs.
- **Exit:** mandatory AT-24 against real importer, AT-16 races, import rollback leaves no candidates, meaning clear invalidates remaining attempts, existing memory/history survives. Import alone creates no learning records or allowance consumption.
- **Trace:** VI-02/03/06/08; VP-10/12/15/16.33; AT-16/24 and VI-AC03/11/13–16 regressions.

### M16 — Results and longitudinal metrics
**Model:** Astra / High. **Dependencies:** M14–15. **Size:** L.

- Implement reusable effective-history calculations and confirmed result projection: initial recall/failure, repetition recovery, final recall, rating distribution, difficult cards/order, partial session counts and N/A denominators. Include historical snapshots after delete and correction effects.
- Implement longitudinal delayed recall (prior due <= review, >=24h, effective initial), early/new/short cohorts, weighted combined rates, coverage, workload, introduction and weakness evidence. No Dashboard UI, mastery score or duration analytics.
- **Exit:** exact boundary and conservation fixtures; deletion, mixed directions, Undo, zero-rating and partial results; bounded difficult list retrieval without truncation.
- **Trace:** VP-09/13/14/15; AT-17–19/21.

### M17 — Practice landing and Custom setup
**Model:** Sol / High. **Dependencies:** M10, M12. **Size:** M.

- Sidebar and Vocabulary navigation-only entry; language-scoped summary, quick Daily start, Custom status/Topics/Library/minimum failures, preview counts and independent remembered direction/size. Show unfinished session across languages with Resume/End. Loading, empty, errors and stale preview recovery.
- **Exit:** real API integration, no transferred Vocabulary filters/selection; default 30 Recognition and Learning; no duration or large-session warning. Desktop/tablet accessible.
- **Trace:** VP-02/04/05/10/11/12; AT-01/03/04/07/11.

### M18 — Focused practice and recovery UI
**Model:** Sol / High. **Dependencies:** M14–15, M17. **Size:** L.

- Shared flashcard experience for both workflows, Recognition/Active Recall/Mixed; hide answers/reading until reveal; stable controls, progress/retries, four ratings and eligible Undo. Confirmed transitions only, no animation delay/extra Next.
- Space, 1–4, U; IME/selection/editing/repeat/overlay guards, focus/live announcements. End dialog, Save & Exit, recover same attempt after restart/reload, minimal unresolved intent, takeover, unknown outcome reconciliation and stale content states.
- **Exit:** actual browser journey including keyboard, failure, unknown response, multi-tab takeover, Undo and recovery; light/dark, 200% zoom and tablet layout. No status-edit controls, unrelated navigation or live performance scores.
- **Trace:** VP-06/11/12; AT-05/11–16/20/23.

### M19 — Results UI and continuation
**Model:** Sol / Medium. **Dependencies:** M16, M18. **Size:** M.

- Automatically show completed/early-ended results, initial/retry/recovery metrics, correct N/A, direction-specific difficult list (five initially then expandable), eligible final Undo, Continue Daily when eligible, ordinary Custom and Back. Durable correction-window close and reload behavior.
- **Exit:** browser tests for final correction, zero/partial results, deleted historical words and remaining workload; no direct difficult-word group session or Dashboard.
- **Trace:** VP-13/14; AT-15/17/18/20.

### M20 — Integrated quality, performance and release
**Model:** Astra / Extra High. **Dependencies:** M15–19. **Size:** XL. Split acceptance/fault, performance, and release review into separate tasks.

- Run all VP AT-01–25 and VI-AC01–19 regressions, trace every locked requirement to tests/evidence. Real PostgreSQL/Gin, generated API contract, deterministic FSRS, browser, concurrent/restart/fault injection, migration and fresh-volume paired restore including active sessions, receipt fences and historical reviews.
- Benchmark 10,000 entries, 20,000 logical directions, 1 million review records. Record reference hardware/OS/browser/DB, density/split, cache conditions, sample size, p50/p95, errors, SQL plans and memory. User-visible p95: reveal <=100ms, rating + next <=200ms, Undo <=200ms, recovery <=500ms, standard start <=500ms, Custom preview <=400ms, All start <=2s. No hidden limit to meet target.
- Target >=80% line and >=75% branch of testable business domain plus every critical invariant. Keyboard, IME, accessibility, desktop/tablet and 200% zoom; no skipped or mocked-only test credited as real integration evidence.
- **Exit:** evidence-based release report, no failed critical integrity condition, verified FSRS parity, import-to-practice flow, all acceptance gates and actual performance results; escalate unmet thresholds rather than adjust silently. Owner sign-off required for changed decisions.

## 5. Delivery gates and operating instructions

- Gate A (M00–01): audited code + agreed interfaces; do not treat candidate DTOs/DDL as final without review.
- Gate B (M07): independent Import release. All VI-AC01–19, including zero writes before confirmation and atomic rollback.
- Gate C (M08–14): verified FSRS + durable engine, before focused UI is completed. No unverified scheduler or incorrect transaction semantics.
- Gate D (M15–19): complete import-to-practice flow, results and interaction. AT-24 mandatory.
- Gate E (M20): integrated quality/performance/restore release.

For each milestone, start a dedicated coding task with the milestone card, relevant exact spec IDs and current commit. First inspect the repository and state the smallest planned change; implement with tests; run relevant existing and new checks; report changed files, actual commands/results, decision deviations and blockers. Keep each change independently reviewable, split XL tasks into focused PRs, avoid unrelated refactors. Use a separate Astra High or Extra High review for M03, M08, M09, M12–15 and M20; reviewer should examine actual diff and tests, not rely on implementation-agent narrative. Human review is required for migrations, scheduling behavior, data integrity and UX sign-off. Do not merge critical failing tests or proceed past a failed dependency gate. Use Luna Low only for mechanical documentation or fixture formatting when warranted.

### Verification boundaries

The uploaded specifications were inspected, not the live TaoTale repository/database. Existing matcher, API/worker reuse, current schema and UI package capabilities are unverified. FSRS reference behavior, dependency license/tag, receipt retention, timezone policy, exact DDL/DTOs and documented Undo/edit edge cases remain technical gates. Relative engineering size, milestone breakdown, model/effort allocation, implementation sequencing and independent releases are proposed planning decisions, not locked owner requirements. Re-estimate after M00; no schedule or cost guarantee. No project source or original spec was changed by creating this roadmap.
