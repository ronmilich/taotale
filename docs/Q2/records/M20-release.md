# M20 · Q2 verification

**Gate E remains open.** Six browser latency targets passed. Mixed All admission missed 2 seconds at p95 and one initial request timed out. AT-21 and AT-25 remain open. No critical transaction, recovery or restore test failed. The requested independent release review and human sign-off are outstanding.

Tested on 13 December 2026 with base `285756f` plus the [M18–19 working tree](M18-M19-practice-ui.md) and the M20 harnesses. Tests use synthetic data only.

## Practice traceability

The following groups cover the 324 distinct locked IDs in the [decision register](../specifications/15-taotale-q2-vocabulary-practice-final-specification.md). The ranges follow Part II §14. Each row identifies the evidence for the group. Product constraints such as the absence of new screens also require inspection. Mapping an ID does not imply independent approval.

| Case | Decision IDs | Evidence |
| --- | --- | --- |
| AT-01 | VP-01.1–7, VP-02.1–7, VP-04.1–5/12, VP-05.3–4/11–15, VP-10.15–18, VP-11.1–10/30, VP-16.2/6–7/23 | Practice setup and Vocabulary handoff, preference isolation and Custom resets |
| AT-02 | VP-03.1–9, VP-04.7/9–11, VP-07.3–5, VP-15.4/6–7, VP-16.5 | Selection and review fixtures isolate languages and opposite directions |
| AT-03 | VP-04.1–12, VP-09.18–19, VP-11.5–10/14, VP-16.7 | Selection joins, previous failures, filter preview and stale Start |
| AT-04 | VP-05.1–15, VP-08.21–22, VP-12.3/21, VP-16.10/26 | Size and empty-selection fixtures, sequential browser admission |
| AT-05 | VP-06.1–15, VP-07.16, VP-09.3–4, VP-11.12–19, VP-16.3–4/23 | Hidden answer and optional reading, delayed reveal and four ratings |
| AT-06 | VP-07.1–18, VP-09.12–14, VP-15.8–17/19, VP-16.3–5/31 | Reference histories, invalid checkpoints, elapsed time and local dates |
| AT-07 | VP-08.1–4/10–13/15–17/20–22, VP-10.1–18, VP-16.6 | Selection order and PostgreSQL due, new, future and status cases |
| AT-08 | VP-08.5–9/14, VP-09.15, VP-12.13/25/30, VP-14.18, VP-15.16–17, VP-16.8/17 | Daily allowance, local-day scheduler and first-rating Undo |
| AT-09 | VP-08.17–19, VP-09.1–8, VP-16.9 | Mixed spacing, opposite exposure and impossible spacing |
| AT-10 | VP-09.1–17/21–22, VP-10.14–15, VP-12.4/28, VP-16.9–10 | All-Again bounds, queue properties and the single-card browser outcome |
| AT-11 | VP-12.1–13/21–24/26/30, VP-15.18/23/31, VP-16.11 | Lifecycle, browser reload, pause and resume, M18–19 Gin restart and M20 restored active session |
| AT-12 | VP-11.18–19, VP-12.14–20, VP-15.1/21/24, VP-16.12–13 | Review rollback and recovery, browser pre-commit abort and dropped committed response |
| AT-13 | VP-12.3/16–22, VP-15.18/20/24–26, VP-16.13–15/18 | Expired commands and corrections, same-key retries and stale requests after restore |
| AT-14 | VP-12.21–26, VP-15.25–26, VP-16.15–16 | Admission races, browser takeover and final Undo versus admission |
| AT-15 | VP-11.23–25, VP-12.23–25, VP-13.19–20, VP-15.18–24, VP-16.16–18 | Undo queue, window, invalidation, rollback, corrected results and durable exit |
| AT-16 | VP-10.11–13, VP-11.14, VP-12.27–28, VP-14.22, VP-15.27–28, VP-16.19 | Vocabulary edits, races, spacing and stale content in the other browser tab |
| AT-17 | VP-09.16–20, VP-12.4–6/29, VP-13.1–13/19–20, VP-16.20/22 | Partial and completed results, zero denominator and effective corrections |
| AT-18 | VP-13.14–24, VP-11.6–8, VP-16.20 | Mixed historical rows, pagination retry, deleted entries and continuation |
| AT-19 | VP-14.1–26, VP-15.17/19/33, VP-16.21–22 | Statistics and correction tests for weighted cohorts, timing boundaries and history |
| AT-20 | VP-01.1/6, VP-11.11–30, VP-16.23–24 | Keyboard, IME, focus, selection, dialog, dark tablet and 200% CSS zoom |
| AT-21 | VP-05.2/7/9, VP-15.30/32–33, VP-16.25–27 | Selection scale, million-event statistics, paged results and performance table |
| AT-22 | VP-15.1–7/15/18–28/34–35, VP-16.18/28 | Populated upgrade, paired volume rehearsal, transaction and expired-key tests |
| AT-23 | VP-15.2–3/29–31, VP-16.29, baseline 03–05/09–12 | Practice contract, OpenAPI lint, generated types and stale mutation handling |
| AT-24 | VP-08.4–15/22, VP-10.3–13, VP-12.10–15/27–30, VP-15.4/6/27–28/35–36, VP-16.30/33 | Vocabulary Import PostgreSQL integration, browser imported fixtures and rated cards |
| AT-25 | VP-16.1–4/25–32 | Coverage probes, this ledger, measurements and outstanding review gates |

The [domain tests](../../../backend/internal/practice/) cover selection, repetition, statistics and the [FSRS reference vectors](M08-fsrs-parity.md). Gin tests live in [httpapi](../../../backend/internal/httpapi/), grouped under `practice_*test.go` by selection, sessions, reviews, Undo, vocabulary, results and contract. Browser journeys cover [setup](../../../frontend/e2e/practice.spec.ts) and [sessions](../../../frontend/e2e/practice-session.spec.ts). Simulated client failures exercise UI handling. PostgreSQL transaction failures and competing requests have separate integration fixtures.

## Import traceability

The [M07 case ledger](M07-import-release.md#acceptance-evidence) details VI-AC01–19 individually. The following crosswalk includes the Practice-era additions.

| Decision | VI-AC cases | Regressions |
| --- | --- | --- |
| VI-01 | 02, 05, 14–16 | Language isolation, creation and sync worker |
| VI-02 | 03, 06, 09, 13 | Duplicate selection and update conflicts, Practice AT-16/24 |
| VI-03 | 04, 07–09 | Field presence, validation and editing |
| VI-04 | 06, 08–09, 13, 18 | Review, correction, stale preview and focus |
| VI-05 | 03, 10 | Topic append, association preservation and overflow |
| VI-06 | 05–08, 11–16 | Identity, boundaries, rollback, replay and synchronization |
| VI-07 | 01, 17–19 | File and paste flows, results, recovery and clipboard |
| VI-08 | 01, 11–17 | Read-only traces, confirmation transactions, recovery, contract checks |

The rerun includes [review](../../../frontend/e2e/import.spec.ts), [confirmation](../../../frontend/e2e/import-confirm.spec.ts), [acceptance](../../../frontend/e2e/import-acceptance.spec.ts) and the Go `TestVocabularyImport*` cases. M07's manual snapshot comparisons are historical evidence. The new [upgrade test](../../../backend/internal/persistence/practice_migration_test.go) applies revision 14 to populated revision 13 twice and checks existing vocabulary and its pending import receipt, revision initialization and absence of synthetic learning data.

## Restore and restart

The extended [Windows rehearsal](../../../scripts/test-backup.ps1) backed up a real active Mixed session after a Hard rating. A new Compose project with separate PostgreSQL and media volumes recovered the same current prompt and correction target. Replay returned the original applied version and unchanged session. A fresh key with stale version returned HTTP 409. Undo restored the original revealed attempt with zero rated initials. Reader, vocabulary, cover and recording checks passed for both languages. A tampered checksum file was rejected. The [backup snapshot](../../../scripts/backup-snapshot.sql) covers all public tables. Receipt expiry is exercised separately by the PostgreSQL review and Undo tests.

## Reproduction and test scope

- In `frontend/` the production build, API lint and generated type freshness, formatting check, lint, UI dependency checks (7 fixtures), typecheck and all 15 Vitest tests passed. Set `TAOTALE_E2E_URL` to a Gin instance on a fresh database. `pnpm exec playwright test practice import shell.spec.ts --reporter=line` passed 44 tests with no skips on desktop light and tablet dark. The session tests include 200% CSS zoom.
- In `backend/`, `go test -count=1 ./...`, `go vet ./...` and, from `db/`, `sqlc vet` and `sqlc diff` passed. The ordinary Go run alone does not establish database coverage.
- Point `TAOTALE_TEST_DATABASE_URL` at an empty disposable `taotale_test` with database creation privileges. Run `go test -count=1 -v ./internal/persistence -run '^Test(PostgresMigrateAndSeed|PracticeMigrationPostgres)$'` **before** HTTP tests. Both passed. Running the empty database check concurrently with HTTP setup initially failed its precondition. It passed on a fresh database in isolation.
- Set `TAOTALE_TEST_PRACTICE_MILLION=1`. Run `go test -count=1 -timeout 15m -v ./internal/httpapi -run 'Practice|VocabularyImport'`. All 28 Practice PostgreSQL tests, contract checks and Import tests passed. The [scale test](../../../backend/internal/httpapi/practice_results_scale_test.go) verified 20,000 ordered, distinct results across 200 pages. Service p50 was 166.3 ms and p95 was 192.0 ms per page. One statistics read took 16.91 s. These measurements are separate from browser latency.
- From the root on Windows with Docker Desktop run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/test-backup.ps1`. This uses mock speech and real storage, PostgreSQL 17.11 and Gin.
- In `backend/`, `go run ../scripts/practice-coverage.go` ran the real unit suites through temporary overlays. The [probes](../../../scripts/practice-coverage.go) count distinct executable statement-start lines, both outcomes of explicit if/for conditions and explicit switch arms. They exclude range iteration mechanics, individual terms of compound conditions, generated code, adapters and UI. The denominator is the two pure Practice business packages. This is not whole-application coverage.

| Package | Lines | Decision outcomes |
| --- | ---: | ---: |
| Practice | 236/244 (96.7%) | 136/144 (94.4%) |
| Scheduler | 49/53 (92.5%) | 28/32 (87.5%) |
| Combined | 285/297 (96.0%) | 164/176 (93.2%) |

## Browser benchmark protocol

Windows 10 Pro build 19045, AMD Ryzen 7 2700X, 16 logical CPUs, 15.9 GiB visible memory, PostgreSQL 18.4 on loopback with 128 MiB shared buffers, production Solid client served by Gin and headless Chromium 159.0.8154.6 at 1440 × 960. The [fixture](../../../backend/internal/httpapi/testdata/practice-results-scale.sql) starts with 10,000 Mandarin Learning entries, no Korean entries, both directions active and due, 50 effective Hard reviews per direction, one million reviews total. This concentrates the full workload in one language. No Topic, source or failure threshold filters. Start from an empty prepared database and load the SQL once in a single connection.

Run `node frontend/scripts/practice-quality.mjs http://127.0.0.1:18321 results.json` against that isolated installation. The [driver](../../../frontend/scripts/practice-quality.mjs) measures one warm-up and 20 sequential repetitions per operation, nearest-rank percentiles, no cache flush. Timing starts at DOM activation and includes the next animation frame after usable controls and expected progress appear. Recovery starts at navigation time zero. API duration is Chromium resource timing for the corresponding mutation or read. Start UI times include the follow-up session read. Reveal waits for enabled rating controls. Daily starts use 30 Recognition cards. Each iteration rates Good, undoes it and reloads the restored revealed card. Custom preview switches to Mixed, then starts All with exactly 20,000 cards. Sessions end early between samples. History grows by one revoked review per cycle, with no changes to effective workload. Missing samples, HTTP errors observed by the browser and target overruns produce a nonzero exit.

## Reference results

All durations below are milliseconds. The complete warm run observed 140 measured transitions plus seven warm-up transitions, zero browser HTTP errors and zero page exceptions. Peak sampled JS heap was 39.4 MiB using Chromium precise memory reporting. The Gin process reached a 46.1 MiB peak working set. These are separate measurements and exclude PostgreSQL. The server also logged seven canceled background setup reads (six summary, one preview) as 503 during navigation. Those cancellations did not surface as failed browser responses.

| Operation | UI p50 | UI p95 | API p50 | API p95 | UI p95 target | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Standard start | 113.6 | 127.8 | 77.0 | 95.6 | 500 | Pass |
| Reveal | 36.3 | 37.9 | 4.5 | 12.4 | 100 | Pass |
| Rating and next prompt | 36.6 | 38.5 | 10.4 | 14.1 | 200 | Pass |
| Undo | 36.8 | 38.4 | 6.3 | 9.4 | 200 | Pass |
| Recovery | 47.9 | 64.5 | 2.6 | 3.5 | 500 | Pass |
| Custom preview | 70.8 | 75.3 | 41.8 | 46.1 | 400 | Pass |
| Mixed All start | 2886.8 | **3163.7** | 2837.5 | 3120.2 | 2000 | **Fail** |

The first attempt at a warm-up failed on the All insert. Gin returned 503 at the existing 10 s request deadline. PostgreSQL reported cancellation of `InsertPracticeSelection`. No unfinished session remained. The full run above followed a diagnostic insertion rolled back with EXPLAIN ANALYZE. All 20 measured All starts exceeded the target, even after warming. The initial timeout is separate from that distribution. No limit, timeout, integrity rule or release target was changed.

### SQL investigation

The [captured plans](evidence/M20-plans.txt) use the sqlc statements in [selection](../../../backend/db/queries/practice.sql) and [sessions](../../../backend/db/queries/practice_sessions.sql). These are single diagnostic executions. Selection and progress plans ran while the separate results stress test was active. Browser measurements followed that test.

- CountPracticeMatches and ListPracticeCandidates used a hash left join of eligible directions with live memory, scanning 10,000 entries and 20,000 memory rows. They took 45.8 and 62.7 ms. Both queries used Mixed, Learning and unrestricted filters.
- GetPracticeProgress on a completed 20,000-card historical session used two review sequence index scans and a bitmap scan on session cards. It touched 10,000 heap blocks and took 287 ms. The historical rows in this fixture are interleaved by session.
- Inserting a fresh selection in a transaction with the same two directions per entry took 4581 ms. The input subquery finished in 164 ms. PostgreSQL reported 20,000 selection guard calls (925 ms), 20,000 foreign-key checks (258 ms), 12,098 shared reads and 111,441,917 WAL bytes. Trigger times overlap the insert. This points to selection persistence as the first optimization area. Preserve validation, lock ordering, atomic admission and the fixed selection in any follow-up.


### Cache experiment

Restarting the disposable PostgreSQL cluster with 512 MiB shared buffers and relaunching Gin gave a second complete run on the same database. The preceding run had added ended sessions and revoked reviews. This is a diagnostic comparison, not a controlled isolation of the cache effect. Mixed All UI p50/p95 were 2285/2687 ms and API p50/p95 were 2243/2649.5 ms. The other six targets still passed. There were zero browser errors and four server-side summary cancellations. Sampled heap peaked at 34.6 MiB and Gin's peak working set at 44.6 MiB. No production setting changed. The [individual browser samples](evidence/M20-browser.csv) include both complete runs with iteration zero marked by index and excluded from percentiles.

## Release review

Keep the original targets and full 20,000-card selection. Profile index writes and per-row validation under the deployment database before changing the persistence design. Rerun both first admission and the warm series after remediation. A faster warm result alone would leave the initial timeout unexplained. The million-row browser run used native Windows PostgreSQL 18.4. The Docker restore used the deployment PostgreSQL version and was not a second browser benchmark.

The automation and measurements above constitute implementation evidence. They do not substitute for the workplan's independent Astra review or owner review of migration, scheduling, data integrity and UX. No release, deployment or policy change was made.
