# 16 — TaoTale: Library Item Series implementation work plan

**Roadmap:** Q2 · Feature 03\
**Baseline:** 15 December 2026\
**Status:** [M0 and M1](../records/series-M0-M1.md), [M2](../records/series-M2.md), [M3](../records/series-M3.md), [M4](../records/series-M4.md), [M5](../records/series-M5.md), [M6](../records/series-M6.md) and [M7](../records/series-M7.md) complete. [M8 verification](../records/series-M8.md) executed on 16 December 2026. All twelve cold routes, both aggregate size checks and the other F7 budgets passed under the approved amendment.\
**Authority:** [15 — Library Item Series final specification](../specifications/15-taotale-library-item-series.md), existing TaoTale specifications 01–14 where not amended by 15.

## 1. Delivery strategy

Implement in small, testable vertical increments on the existing Go/Gin + PostgreSQL/sqlc + SolidJS/TypeScript application. The primary goals are safe membership transactions, one unified Library view, reliable item reading status, a low-friction management/reading experience and atomic content import. Do not redesign unrelated functionality or introduce new infrastructure.

The specification is authoritative; this document sequences work and does not add product scope. The schedule is dependency-based, not a calendar commitment or an estimate of work already done. Actual effort depends on repository state, existing import/idempotency implementations, UI-library capabilities and regression coverage. Verify these first, then estimate implementation tasks against the real codebase. Every milestone has an exit gate and can be reviewed independently. Use a development branch and disposable test database, never the user's only populated database.

### 1.1 Milestone map

| Milestone | Outcome | Dependency | Relative effort / risk | Primary acceptance evidence |
|---|---|---|---|---|
| M0 | Repository audit, contract decisions and protected baseline | None | Small / high uncertainty | Baseline test report, contract gaps, backup proof |
| M1 | OpenAPI, migration and domain persistence foundation | M0 | Medium / high integrity risk | AC-23,24,26 foundations |
| M2 | Series lifecycle and atomic membership/order services | M1 | Large / high concurrency risk | AC-01–06 backend, AC-23–25 |
| M3 | Item reading status and revision-safe transitions | M1; coordinate M2 shared item writes | Medium / medium risk | AC-14–16 backend and ordinary Reader |
| M4 | Unified Library query, cards, filters and visible statuses | M2, M3 | Large / medium query/UX risk | AC-07–10,14 card reflection |
| M5 | Series details, creation and management UI | M2, M4 | Large / accessibility risk | AC-01–06,08–10,28 |
| M6 | Contextual Reader navigation and lifecycle | M3, M4, M5 | Medium / high playback regression risk | AC-10–16 |
| M7 | Unified atomic Items & Series import | M2, M3, M4 | Medium / replay and validation risk | AC-17–22 |
| M8 | End-to-end hardening, migration/restore and release | M0–M7 | Large / release risk | All AC-01–30; final evidence |

M3 may proceed alongside backend M2 after M1 if separate changes are coordinated around item lifecycle and generated contracts. M7 backend may start after M2/M3 before M6, but complete UI integration after the unified Library is available. Recommended solo-developer order is M0→M1→M2→M3→M4→M5→M6→M7→M8. Avoid broad parallel changes to the same schema, service or Reader state. These relative effort bands are planning judgments, not measured duration estimates.

```mermaid
flowchart TD
  M0[ M0 Repository audit ] --> M1[ M1 Contract and schema ]
  M1 --> M2[ M2 Series transactions ]
  M1 --> M3[ M3 Reading status ]
  M2 --> M4[ M4 Unified Library and cards ]
  M3 --> M4
  M4 --> M5[ M5 Details and management ]
  M3 --> M6[ M6 Reader navigation ]
  M5 --> M6
  M2 --> M7[ M7 Unified import ]
  M3 --> M7
  M4 --> M7
  M6 --> M8[ M8 Release validation ]
  M7 --> M8
```

### 1.2 Definition of done for every milestone

- Focused code changes with reviewed API/SQL/TS contracts synchronized; generated code refreshed, no manual modifications to generated files.
- Existing applicable tests and new focused tests pass; actual commands/results recorded, no unexecuted test marked pass.
- Errors, pending states, accessible labels and owner/language isolation verified for touched paths.
- No regressions in item identity, source text, audio assets/timing, vocabulary, Favorites, drafts, revisions, local resume or backups.
- No unapproved feature expansion; note changes or blockers in milestone record. Keep committed code usable; avoid exposing dead-end UI before supporting API is ready. Existing app release can remain on the stable branch until integration gates pass.

## 2. M0 — Repository audit and protected baseline

**Goal:** establish factual implementation starting point before modifying application code.

### Tasks

- [x] M0.1 Inspect actual repository tree, current app/backend versions, route naming, sqlc queries, migration runner, schema, OpenAPI and generated client types. Compare to specs 01–14 and final 15; document differences instead of rewriting unrelated code.
- [x] M0.2 Inspect existing Import page/Vocabulary JSON import input mechanism, parsing/validation, success/error UI, replay/idempotency service, normalized Topic identity and default custom Topic colors. Identify reusable functions, not just visual similarity.
- [x] M0.3 Inspect item lifecycle (draft/direct publish/saved publish/revision/delete), focused Favorite/Notes/vocabulary mutations, timestamps/creation-based sort, cover reference cleanup, active asset health and existing local resume key.
- [x] M0.4 Inspect external SolidJS UI package's dialog, popover, focus, keyboard and reorder support; build tiny accessible drag-handle/pick-and-place spike if necessary. Choose smallest verified approach; no new framework or dependency by default. Record if a UI library enhancement is needed and its boundary.
- [x] M0.5 Inspect default body limits, import 1 MB cap feasibility, actual idempotency retention/expiry and replay locking. Define bounded full-order/multi-association request strategy consistent with no product chapter cap. Do not invent a maximum number of chapters as a UX rule.
- [x] M0.6 Verify media-health evidence available for incomplete-duration projection without per-card file decoding. Record how known missing/invalid audio is surfaced and tested.
- [x] M0.7 Run baseline Go, integration, frontend typecheck/build/component and E2E tests as available. Record actual versions/commands/failures; separate pre-existing failures from feature regressions. Record initial representative Library query/performance behavior.
- [x] M0.8 Back up populated PostgreSQL and matching media consistently using existing backup policy; rehearse disposable restore if not already evidenced. Create branch and disposable test fixtures.

**Deliverables:** audit/decision log, baseline evidence, backup/restore evidence, implementation task estimates based on actual repository, final contract issues list. No new product decision unless a genuine incompatibility requires owner review.

**Exit gate:** actual repository is understood; data protected; import/replay/reorder/media/size issues have concrete implementation paths; tests can run. Block schema changes on unresolved integrity or backup risks. See the [baseline and backup record](../records/series-M0-M1.md).

## 3. M1 — OpenAPI and database foundation

**Goal:** make new persisted entities and transport contracts explicit before building behavior.

### Tasks

- [x] M1.1 Author/update canonical OpenAPI 3.1 for `/library`, `/series`, membership/order, status, `/import/library` and item creation/detail extensions. Freeze parameter names, nullability, typed errors, versions, current-asset automatic status preconditions, body bounds, examples and response codes; use exact two-root-property import schema, reject additional fields.
- [x] M1.2 Add reviewed forward migration: `library_series`, `series_topics`, new `series_id`, `series_position`, `reading_status` columns. Set existing published items `new`, drafts null, all standalone. Add composite owner/language FK, paired-null and reading-status checks, deferred position uniqueness, required indexes. No cascade item deletion.
- [x] M1.3 Add sqlc SQL query files and generate DB Go types/methods. Update existing media reference cleanup to include Series cover; preserve existing Topic cleanup/default protection. Add minimal fixtures for all domain states.
- [x] M1.4 Generate TypeScript API types and verify Go/TS contract tooling. Ensure existing callers remain compatible; extend item summaries/detail without exposing internal storage or owner authority.
- [x] M1.5 Test clean install, populated migration, seed/restart, invalid SQL writes (half-null position, negative/duplicate position, cross-language/owner, published null or draft non-null status). Compare pre/post UUIDs, source bytes, timestamps, version, Favorite, vocabulary and audio references. Verify valid same-language membership and empty Series.

**Deliverables:** reviewed migration, sqlc outputs, OpenAPI and client types, test fixtures, migration report. No new progress table or Chapter entity.

**Exit gate:** real PostgreSQL migration succeeds clean/populated; old data unchanged except intended backfill; SQL rejects invalid membership/status; generated contract tests pass. AC-23/24/26 foundation verified (contiguity requires M2). Rollback/cutover strategy follows baseline backup/forward migration policy; don't depend on destructive down migration on live data.

## 4. M2 — Series domain and transactional membership

**Goal:** implement core domain mutations before UI orchestration.

### Tasks

- [x] M2.1 Implement independent Series create/read/list/metadata update, fixed language, Topics, optional cover and focused Favorite. Reuse existing validators, staged media references, default/cleanup behavior; expected version and timestamp semantics.
- [x] M2.2 Implement atomic append of existing standalone item(s), selection-order append, validated same owner/language, reject duplicate/ineligible batch. Use parent row lock, item locks and deferred uniqueness where needed.
- [x] M2.3 Extend ordinary item create and direct publish with optional Series context. Reuse existing draft/READY/idempotency lifecycle and atomic membership; no placeholder or failed standalone fallback. Preserve membership on later draft publish/edit/revision.
- [x] M2.4 Implement focused detach/move/reorder, close source gaps, deterministic two-parent lock order, expected source/destination versions and membership rechecks. No-op same-position reorder or same-destination move without bumps. Entire ordered set validated.
- [x] M2.5 Extend ordinary item delete to close membership gap, preserve vocabulary entries and release only unused media. Implement Series delete by explicit detach all then delete; preserve item state and media, remove Series Topic joins; version-confirmed consequences.
- [x] M2.6 Add thin Gin endpoints and error mapping. Make version-sensitive requests explicit; no hidden overwrite. Return confirmed affected versions/state or coherent detail for refresh.
- [x] M2.7 Unit and real DB integration tests: append order, missing/cross-language/duplicate selection, invalid reorder sets, no-op writes, rollback after each intermediate failure, concurrent append/reorder/move/deletion, opposite moves lock order, parent gone during item save, stale membership/version, unchanged item fields and pinned audio. Test automatic Topic deletion and cover cleanup references.

**Deliverables:** transaction-aware Go services and sqlc queries, API handlers, focused integration tests. No internal HTTP, separate collection framework or external calls inside transaction.

**Exit gate:** AC-01–06 backend behavior, AC-23–25 membership/transaction checks pass; no partial writes, gaps, duplicate positions or lost items. All item lifecycle paths maintain invariant. Do not progress to management UI on unreliable membership logic.

## 5. M3 — Item reading status

**Goal:** general item status works independently of Series and reliably survives revisions and membership.

### Tasks

- [x] M3.1 Add focused manual status setter for published item; drafts reject. Initial publication sets `new` atomically. Preserve status on revised text/voice/audio publication, ordinary edits, Favorite and membership; no content version/updated_at changes from status alone.
- [x] M3.2 Add conditional automatic setter scoped to current active asset and allowed forward transition. Start only `new→in_progress`, end `new/in_progress→completed`; no stale asset mutation, no auto downgrade. Return confirmed state for no-op. No extra status-version column.
- [x] M3.3 Integrate existing ordinary Reader: one auto write when playback actually advances, native audio end completion, no write on open/resume/paused seek, no coverage threshold or unload dependency. Serialize pending manual/automatic writes; suppress future auto after manual choice during same mounted Reader. Across tabs preserve approved conditional semantics without promising global manual precedence.
- [x] M3.4 Build reusable `ReadingStatusControl` and common icon/label presentation for item cards, Reader and chapter rows. Draft availability label noneditable. Use existing UI-library menu/focus/feedback. No Editor/picker setter.
- [x] M3.5 Unit/DB/API/component tests for default/null status, actual playback versus restore, repeat playback, end, manual reset/complete with missing audio, delayed auto after manual choice, obsolete active asset, cross-tab conditional races, revision preservation, failed/unknown writes and no audio remount.

**Deliverables:** status endpoint, lifecycle integration, reusable status control, focused tests. No session/history/progress table.

**Exit gate:** AC-14–16 core behavior passes on ordinary items; current asset conditional updates and manual override tested; no repeat tick-driven writes or audio resets. Card propagation and contextual Reader tested in M4/M6.

## 6. M4 — Unified Library query and cards

**Goal:** one coherent Library, not two lists merged after pagination. Every card displays applicable status.

### Tasks

- [x] M4.1 Implement set-based SQL unified read (`UNION ALL`) with owner/language, contextual member visibility, literal own-title search, independent Topics/Favorite, actual member difficulty, derived availability and reading-status predicates. Apply sort and total/page after union; stable kind/UUID ties. Coherent count/page snapshots.
- [x] M4.2 Implement derived Series summary (counts, min/max, exact ratio, known validated duration/incomplete flag, status, continuation target). Independently aggregate Topics/member data to avoid inflated totals. Share calculation/policy with details.
- [x] M4.3 Extend existing `/items` selection behavior as needed (standalone candidates); add `/library` unified read and typed client access. Inspect query plans and verify existing budgets with representative dataset.
- [x] M4.4 Extend Library URL filters and content selector, existing sort/page/debounce/history, reset/clamp behavior. No second filter store. Preserve filters on applicable return.
- [x] M4.5 Extend `LibraryItemCard` (parent link/true chapter number, mandatory Draft or reading status). Add `LibrarySeriesCard` (own metadata, status, counts, progress, drafts, stable placeholder, direct Start/Continue/Read again plus Open Series). Every card, including empty/draft-only and media-failure cases, must visibly show applicable status. Series derived status read-only. Avoid nested controls, hover-only status, player or chapter grid.
- [x] M4.6 Implement targeted projection refresh on confirmed status/Favorite/publication/membership/metadata changes; maintain creation-based sort. Retain previous safe data while refreshing. No N+1 fetches.
- [x] M4.7 Test default All/Items/Series, substantive filters, independent title/Topic/Favorite matching, actual difficulty versus range, explicit Unspecified, mixed independent aggregate predicates, specific reading status excludes drafts/no-published, tie pagination, sorting after mutation, stale target behavior, all status labels in every card mode and tablet layout. No false progress/duration.

**Deliverables:** unified endpoint/query, typed response, Library controls/cards, filter and projection tests, query/performance evidence.

**Exit gate:** AC-07–09, AC-14 card reflection verified; continuation target unit checks (AC-10); every rendered card status visible and accessible. Existing ordinary Library actions still functional. No new data duplication.

## 7. M5 — Series details, create/edit and management UI

**Goal:** compact book-like details, with explicitly entered administrative mode and reuse of existing Editor.

### Tasks

- [x] M5.1 Implement coherent Series details projection with ordered lightweight summaries (no full source/audio); `/series/:seriesId` by stored language. Shared continuation/progress policy, loading, error/retry and empty/draft-only guidance.
- [x] M5.2 Unified Create control (New Item fast path, New Series); shared `SeriesMetadataDialog` for create/edit. Reuse cover upload, Topic selector, form validation, dirty guard/focus, version handling. Create navigates to details; no wizard.
- [x] M5.3 Series overview and chapter rows with numbers, title/difficulty/duration/status/Favorite, direct reading action; drafts open existing Editor. Every published row selectable; no filters/sort/search on list.
- [x] M5.4 Local management mode, Done exits mode. Add chapters → ordinary Editor with Series context; preserve input if save/parent failure. Existing saved item menu add/move/remove actions, explicit destination/confirmation, no permanent membership form field.
- [x] M5.5 Searchable multi-select existing standalone items; preserve selection across pages, show order/count, atomic append. Reuse existing filter/search behavior.
- [x] M5.6 Accessible reorder handle with mouse/touch/keyboard/non-drag pick-and-place; optimistic changed drop, one atomic request, no write while dragging/no-op drop, block conflicting pending mutations, rollback/reconcile/version conflict. Use M0 capability decision. No separate visible up/down controls.
- [x] M5.7 Confirm Series deletion with current count/consequences, reconfirm stale version, preserve all member data; ordinary member delete includes consequences. Targeted invalidation and Library return/clamping.
- [x] M5.8 Component/E2E tests for create/edit shared dialog, management toggle without writes, create chapter draft/direct publish, add selection, all membership actions, reorder accessibility/failure, empty/draft-only, independent status/Favorite, deletion and stale version/dirty input.

**Deliverables:** details route, dialogs/components, management and Editor integration, browser evidence. No `/manage` route, generic bulk toolbar or direct import entry.

**Exit gate:** AC-01–06 end-to-end, AC-08–10 details, AC-28 management accessibility; ordinary Editor/Reader/Topic/media flow unaffected. All member data preserved on Series deletion and move.

## 8. M6 — Contextual Reader navigation

**Goal:** one ordinary Reader, independent recordings, strict order and safe item remount.

### Tasks

- [x] M6.1 Extend item detail with coherent lightweight `seriesContext` (parent, true position/count, strict adjacent refs, full ordered lightweight chapter refs). Standalone null. No separate navigation service or additional full-content fetch.
- [x] M6.2 Add compact contextual header, linked parent, Previous/Next, end-of-transcript Next/last Series link and accessible chapter picker. Show draft block explanation; no skipping. Direct published selection after drafts allowed.
- [x] M6.3 Key full item-specific Reader lifecycle by item UUID. Honor existing dirty Notes guard; outgoing resume save, audio/listener/request cleanup; incoming exact text/audio/timings and own resume; no autoplay. Keep existing preferences and unrelated interaction behavior.
- [x] M6.4 Freeze mounted Series navigation snapshot; no polling/focus revalidation/automatic target substitution. Fresh mount/reload refreshes. Follow displayed UUID; stale deleted/draft/parent recovery via ordinary route handling. Own status remains authoritative without replacing navigation snapshot.
- [x] M6.5 Integrate shared Start/Continue/Read again targets from card/details and status controls, with no automatic next on end. Preserve browser history and explicit Library/parent links.
- [x] M6.6 E2E tests: first/last, draft adjacency in both directions, picker direct, direct URL, item move/detach/reorder in another tab, stale destination delete, old response cancellation, dirty guard canceled navigation, asset-pinned resume, missing media fallback, source revision status preservation, no autoplay/audio end navigation, no remount for Favorite/theme/Notes/status.

**Deliverables:** API projection, Reader contextual components, lifecycle integration and navigation/playback tests.

**Exit gate:** AC-10–16 pass in contextual Reader, existing exact-source/timing/audio/vocabulary regressions pass for supported languages. No new global Reader/Series session store or player engine.

## 9. M7 — Unified Items & Series import

**Goal:** externally authored JSON becomes ordinary drafts and new Series in one explicit operation.

### Tasks

- [x] M7.1 Implement strict import DTO/decoder matching §17: exactly required `items` and `series` arrays, chapter language inheritance/match, required nonblank title/text, allowed optional fields/defaults, exact decoded Unicode/whitespace, correct length units, reject unknown and wrong type. Enforce 1,000,000 encoded-byte cap before excessive parsing.
- [x] M7.2 Resolve existing Topics by normalized global key, deduplicate per entity, create missing custom Topics with ordinary colors/rules, independent associations, limits. Handle concurrent normalized-name creation correctly. No implicit inheritance or overwrite.
- [x] M7.3 Implement small transaction-aware import orchestration using ordinary draft and Series creation functions. Create new standalone items and ordered Series (empty allowed), no existing-ID matching, no external TTS/generation/vocabulary write. Backend assigns identities and positions. Whole batch rollback including Topics.
- [x] M7.4 Integrate existing idempotency table: same key+intent atomic replay, changed intent conflict, concurrent duplicate suppression, durable counts result committed with content. Confirm expiry/unknown-outcome recovery behavior. No dedicated history table or background worker.
- [x] M7.5 Extend actual existing Import page and reusable Vocabulary import controls with Items & Series category, JSON format example, one explicit Import action, pending/validation/success feedback and counts. Preserve input on failure and immutable intent/key on uncertain result; no wizard/mandatory preview. Refresh affected Library/Topics. Existing Vocabulary import unchanged.
- [x] M7.6 Test standalone, mixed, multiple languages, empty Series/both arrays empty, malformed/unknown/Unicode/wrong types, invalid fields, boundary bytes, duplicate titles, normalized Topic reuse and new creation, mid-batch fault rollback, same-key concurrent replay/lost response/conflict/expired uncertain, intentional new-key import, draft status and zero paid provider calls. E2E import standalone then associate to existing Series using M5.

**Deliverables:** import API/service/validation/replay, Import page extension, documented sample JSON, tests and counts examples.

**Exit gate:** AC-17–22 pass, no partial writes/duplicate accidental imports, no paid synthesis, original vocabulary import regression passes. No export, existing-Series direct import, merge or dedup.

## 10. M8 — Hardening and release certification

**Goal:** prove the complete feature and unchanged baseline on representative local installation before release.

### Tasks

- [x] M8.1 Execute all §21 edge cases and AC-01–30. Record test IDs, actual pass/fail/skip, environment, evidence. Fix any blocking correctness/accessibility regression.
- [x] M8.2 Fault/concurrency tests with real PostgreSQL: rollback midway, opposite moves, append vs detach/delete, stale reorders, duplicate import replay, Topic races, automatic status vs revision/old asset, multiple browser tabs. Check no invariant violation/deadlock left unresolved.
- [x] M8.3 Representative query plans and performance (F7 baseline plus Series), pagination ties/combined filters, large Series ordering and operation limits, coherent projections, no per-card/chapter requests or full-source summary loads. Validate actual incomplete-duration reporting; don't invent missing audio data.
- [x] M8.4 Desktop/tablet and keyboard accessibility, visible status on every item/Series card, contrast/focus/zoom/reduced motion, accessible reorder handle and single-pointer alternative, modal/popover focus, no nested or hover-only controls. Record manual and automated evidence. No phone-specific QA gate.
- [x] M8.5 Verify migration in disposable populated copy and clean startup, restart retention, existing audio bytes/segments/resume, ordinary Editor draft/preview/publish/revision, Favorites, Notes, Vocabulary, Topic deletion and cover cleanup. Existing provider validation unaffected; use mock provider in ordinary CI.
- [x] M8.6 Perform consistent paired PostgreSQL + media backup/restore rehearsal into fresh volume/root. Verify Series, positions, item status, Topics, Favorites, existing IDs and media hashes; open sample Readers. Preserve real data and avoid destructive restore onto only copy.
- [x] M8.7 Security/contract/build gates: strict JSON/size/Unicode, owner/language, local origin/Host, sanitized errors/logs, media reference safety, sqlc/OpenAPI/TS drift checks, dependencies and build. Reconcile affected specs 01–14 by targeted amendments/links per governance (15 remains feature authority); update actual route/contract docs and work plan evidence. No broad rewrite of unrelated specs.
- [x] M8.8 Prepare release report and cutover checklist; confirm clean backups and actual migration readiness, known limitations documented, no scope exclusions implemented. Release only when all mandatory gates pass; unverified acceptance is not pass.

**Deliverables:** release evidence report, final test register, migration/restore proof, query/performance results, synchronized code/contracts/docs. See the [M8 evidence and cutover checklist](../records/series-M8.md). The exit gate passed after the optimized build met the approved cold-route JavaScript and total JavaScript and CSS limits.

**Exit gate:** all AC-01–30 verified, existing baseline regression and safety gates pass, restore evidence available, no material unresolved integrity or accessibility defect. Any deviation from locked scope or acceptance requires explicit approval, not silent waiver.

## 11. Acceptance traceability and verification matrix

The [M8 acceptance register](../records/series-M8.md#acceptance-register) records the actual results for all 30 functional criteria. The table below maps the verification methods. The F7 performance checks passed.

| AC | Requirement | Delivery milestone(s) | Final verification |
|---|---|---|---|
| AC-01 | Empty Series create/edit | M2/M5 | API + browser |
| AC-02 | Ordinary chapter creation | M2/M5 | DB atomic save/publish + E2E |
| AC-03 | Multi-association | M2/M5 | DB and selection E2E |
| AC-04 | Reorder | M2/M5 | DB concurrency + accessible E2E |
| AC-05 | Move/detach preserve data | M2/M5 | DB before/after + E2E |
| AC-06 | Delete Series preserves members | M2/M5 | DB rollback + E2E |
| AC-07 | Unified filters/pagination/status cards | M4 | Query fixtures + responsive E2E |
| AC-08 | Independent Favorites/Topics/status presentation | M2/M3/M4/M5 | DB/API + component/browser |
| AC-09 | Derived difficulty/statistics | M4/M5 | Unit/SQL aggregation + UI |
| AC-10 | Continuation target | M4/M5/M6 | Unit + card/details E2E |
| AC-11 | Strict adjacency and drafts | M6 | Navigation E2E |
| AC-12 | Remount and resume | M6 | Audio lifecycle E2E |
| AC-13 | Stable snapshot | M6 | Multi-tab E2E |
| AC-14 | Automatic progress/end and card reflection | M3/M4/M6 | Conditional SQL + E2E |
| AC-15 | Manual override/no downgrade | M3/M6 | API race + Reader E2E |
| AC-16 | Revision/membership status preservation | M2/M3/M6 | DB/API + E2E |
| AC-17 | Unified JSON import | M7 | Schema/API + browser |
| AC-18 | Empty Series/order | M7 | DB + browser |
| AC-19 | Topic creation/reuse | M7 | DB concurrency/normalization |
| AC-20 | Atomic import rollback | M7 | Fault injection |
| AC-21 | Safe replay | M7 | Concurrent/retry DB integration |
| AC-22 | Draft import, no synthesis | M7 | Provider mock call counts + DB |
| AC-23 | Owner/language integrity | M1/M2/M7 | Direct SQL + service tests |
| AC-24 | Positions | M1/M2/M7 | Constraint/transaction tests |
| AC-25 | Concurrent mutations/recovery | M2/M3/M5/M7/M8 | Real DB and multi-tab |
| AC-26 | Migration preserves data/audio | M1/M8 | Populated migration comparison |
| AC-27 | Restart/restore | M8 | Fresh-volume paired restore |
| AC-28 | Accessibility and every card status | M4/M5/M6/M7/M8 | Automated + manual desktop/tablet |
| AC-29 | Existing regressions | M0–M8 | Full baseline suite |
| AC-30 | Scope/no redundancy | M1–M8 | Schema/API/UI/code review |

## 12. Principal risks and mitigation

| Risk | Mitigation / gate |
|---|---|
| Existing repository diverges from target docs | M0 inventory; map behavior without broad refactor; freeze actual contracts. |
| Partial membership writes or race gaps | M1 constraints, M2 parent-first deterministic locks/recheck, real DB rollback/concurrency. |
| Unified pagination incorrect or aggregate fan-out | M4 union before paging, independent aggregates, tie fixtures and query plans. |
| Lost/late automatic status writes | M3 during actual playback, conditional asset/state check, manual serialization, explicit failure recovery. |
| Reader remount breaks resume/audio | M6 canonical item keys, dirty guard and asset-pinned resume tests; no autoplay. |
| Reorder inaccessible or unavailable in UI package | M0 spike; M5 verified handle with touch/keyboard/non-drag; no separate move buttons. |
| Unknown import response duplicates content | M7 transactional replay and immutable key/intent, documented expiry behavior. |
| Huge import/order payload | M0/M1 cap verification and bounded operation strategy; M7 inclusive 1 MB import validation; no arbitrary chapter product limit. |
| Missing audio falsely counted as verified duration | M0 evidence and M4 projection, M8 incomplete-duration verification. |
| Media cleanup deletes Series/member cover | M1/M2 reference audit, post-commit cleanup checks, M8 restore. |
| Status hidden on cards due to no published content or narrow layout | M4 explicit availability label for null, M8 responsive/accessibility tests. |
| Scope creep | Reject export, native Series AI, direct append import, continuous playback, progress/history/counters, new infrastructure. Review AC-30 each milestone. |

## 13. Milestone tracking template

Use this record in the actual development project. Do not mark complete based on planning alone.

```markdown
### Mx — Milestone name
- Status: Not started | In progress | Blocked | Verified
- Branch / commit:
- Dependencies satisfied:
- Contract / migration revision:
- Tasks completed:
- Tests executed (commands, environment, pass/fail/skip):
- Acceptance IDs verified:
- Evidence links / artifacts:
- Risks, deviations or unresolved defects:
- Exit gate: Not met | Met (with evidence)
```

Initial implementation status: M0–M8 were unstarted at discovery. See the status above for current verification. Discovery is complete; implementation verification is not. This sequencing, task breakdown and relative effort/risk labels are proposed engineering planning choices, not additional product decisions or calendar estimates. Reassess after M0 using actual repository evidence.
