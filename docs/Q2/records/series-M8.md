# Library Item Series M8 — Release verification

16 December 2026 · [Specification §21](../specifications/15-taotale-library-item-series.md) · [Work plan](../plans/16-taotale-library-item-series-work-plan.md) · `codex/library-series-m0-m1`

**M8 release gate passed.** All 12 routes pass the cold-load check. Both production file totals are within budget. No installed data was migrated and no release was deployed.

The [approved amendment](../specifications/15-taotale-library-item-series.md) applies the original 115 KiB JavaScript limit to each complete cold route. The new 170 KiB cap across all JavaScript files is below the 182.9 KiB shipped in M8 revision `9f5a150`. The 12 KiB total CSS limit and all timing and memory limits are unchanged.

| Gzipped bytes | Pre-Series 292fbd5 | M8 9f5a150 | Optimized | Limit | Spare |
| --- | ---: | ---: | ---: | ---: | ---: |
| Largest cold route, item editor | — | — | 107,535 | 117,760 | 10,225 |
| All JavaScript files | 161,838 | 187,312 | 172,757 | 174,080 | 1,323 |
| All CSS files | 18,762 | 20,555 | 12,023 | 12,288 | 265 |

The [build](../../../frontend/vite.config.ts) keeps routes lazy, shares common modules and links one stylesheet. [Production CSS processing](../../../frontend/build/styles.ts) shortens scoped names and folds fixed spacing and radius values while preserving theme overrides and runtime values. The changes save 14,555 JavaScript bytes and 8,532 CSS bytes compared with `9f5a150`. PostCSS and Node types are direct development dependencies. Runtime dependencies are unchanged.

The [F7 check](../../../frontend/scripts/quality-bundles.mjs) gzips each of the 17 JavaScript files and the CSS file independently with Node, excluding fonts and media. Each route opens in a fresh browser context and counts the shell, shared modules, preloads, redirects, route imports and inline scripts. The [raw measurements](evidence/series-M8/quality.json) list the files loaded by each route. The local and Docker production builds matched on all 18 filenames and compressed sizes.

## Tested revision and environment

M8 parent `9f5a150` plus the production build changes in this commit. Use `git rev-parse HEAD:backend HEAD:frontend` at the report commit to identify the tested code independently of this record.

| Input | Digest |
| --- | --- |
| Backend Git tree | `40e986fc9229866719e71f8845aa8d8f3211cf7b` |
| Frontend Git tree | `634bff3fd6a85a7831e3f64b3b89e04e60061402` |
| [0015](../../../backend/db/migrations/0015_library_series.sql) SHA-256 | `91d852303f9859948c483366f632449be66d64fae6b2cabd75c9abab0ea9c9fb` |
| [0016](../../../backend/db/migrations/0016_library_import_receipts.sql) SHA-256 | `63f21501cad2470c87a71cb7d5be47cb53dae469851f0a685097cf95812afd42` |
| [OpenAPI](../../../backend/api/openapi.yaml) SHA-256 | `ee4574c4c54328ef308baf4a86486cb69109cb3264babc80e44c54d58b696fcb` |

Windows 10 build 19045, Ryzen 7 2700X, 16 GiB RAM, Docker Linux amd64, PostgreSQL 17.11, Go 1.27.5, sqlc 1.31.1, Node 24.19.0, pnpm 11.25.0, Solid 2.0.4 and native controls with Iris CSS. Playwright 1.65.1 ran Chromium 159.0.8154.6 at 1440×960 light and 768×1024 dark. Synthetic data and mock speech only. No paid calls, physical device or screen reader tests.

## Verification runs

The optimized build passed fresh frontend, production dependency audit, browser, F7, fault and privacy, and paired restore checks. The Go, PostgreSQL race, speech SDK and schema upgrade results come from `9f5a150`. The only change under `backend` allows the Docker build to include the CSS build helper.

- **Pass** — Go formatting, module verification, `go test ./...` (16 packages with tests), `go vet ./...`, Staticcheck v0.8.2, Practice coverage check, `sqlc vet` and `sqlc diff`. Vocabulary confirmation now distinguishes safe validation messages from internal errors. The HTTP response keeps the authored user-facing text.
- **Pass** — `pnpm check:ui:test` (7), UI checks, format, lint, typecheck, Redocly and generated TypeScript drift check, Vitest (32 in 13 files) and production build.
- **Pass** — production pnpm audit and license listing, Linux speech-worker SDK 1.53.0 test and build, Go license report and both govulncheck invocations. The initial scan found GO-2026-7052 and GO-2026-7038. Updating Go 1.27.4 to 1.27.5 and x/net 0.60.0 to 0.64.0 cleared the reachable findings. The SDK build checks local integration only.
- **Pass** — `python scripts/test-faults.py` checked forced item and nested import rollback, replay, read-only staging, outage, checksum refusal, restart, two Reader recovery tests and private markers in the shipped client and service logs. The failed import left no Series, item or new Topic. The router tests include TestLocalWritePolicy, TestLocalHostRequiredForReads, TestRequestLogsExcludePrivateData and TestHealthAndSanitizedErrors.
- **Pass** — `pnpm test:e2e` against a newly built mock project, 168 passed in 5.3 minutes (84 per profile), zero skipped or failed.
- **Pass with one optional skip** — [database harness](../../../scripts/test-db.sh) with 50 top-level PostgreSQL tests passed, zero failed, optional TestPracticeResultsScalePostgres skipped. The disposable Linux run also mounted testdata read-only, ran `go test -race ./...` without database variables and enabled `-race` for the Series, working revision and Library import database groups. The final dump restored into another database with an identical snapshot digest.
- **Pass** — Gitleaks v8.30.1 scanned 81 commits through the original M8 run with no leaks.
- **Pass** — `python scripts/quality.py` completed 45 visual captures. All 12 cold routes, both production file totals and all timing and memory checks passed.

## F7 and interaction review

[Raw samples](evidence/series-M8/quality.json) · [Default plan](evidence/series-M8/browse-default.txt) · [Combined plan](evidence/series-M8/browse-combined.txt)

Each language has 500 published items, 50 drafts, 5,000 words and 20 Series with ten chapters each. The 100 Topics are global. The fixture keeps the four recording templates standalone and assigns difficulty independently of language. The [harness](../../../scripts/quality.py) runs EXPLAIN ANALYZE with buffers on the generated BrowseLibrary query after ANALYZE.

| Query | Eligible / page | Planning / execution | Observations |
| --- | --- | --- | --- |
| Mandarin default, newest | 370 / 8 | 3.071 / 1.930 ms | 350 standalone and 20 Series. The default plan avoids the member aggregate. |
| Korean advanced, published, in progress, title ascending | 27 / 8 | 2.572 / 1.780 ms | Members eligible, one grouped scan for Series, in-memory sort. |

The SQL plans measure ranking and total only. Batched page hydration, Topics, member summaries and recording checks are included in HTTP timings. The browser request counter rejects item or Series detail reads while rendering cards. The large-order test appended and reversed 2,700 UUIDs with exact positions, including a streamed request. No index or persisted aggregate was added for these plans.

| Measurement | Observed | Limit |
| --- | --- | --- |
| API p95 in ms, 5 warmups then 40 reads each | Library 24.748, combined 19.988, Series only 22.395, Series detail 16.701, item list 17.480, item detail 17.089, vocabulary 16.057, stats 15.977 | 400 each |
| First render in ms, 7 fresh pages each | Library 311.4, Series 317.5, vocabulary 249, Mandarin Reader 235.6, Korean Reader 206.7 | 2,500 lists and detail, 2,000 Reader |
| Worst seek / sampled highlight delay in ms | Mandarin 109.8 / 0, Korean 110.1 / 0 | 150 each |
| Editor input to paint p95 | 33 ms | 100 ms |
| 20 navigation cycles after warmup | 851,248 bytes peak heap growth, 0 additional DOM nodes | 8 MiB, 240 nodes |

The first complete F7 run retained 1,860 extra DOM nodes over 20 cycles. Chromium showed detached sidebars. Reusing the sidebar with native hidden state on focused routes kept every final sample at 2,602 nodes and 150 listeners. The focused Reader and Practice layouts keep sidebar controls out of keyboard navigation.

The [screen matrix](../../../frontend/scripts/quality-screens.mjs) produced 45 screenshots including light and dark at 1280×800, 1440×960 and 768×1024, plus loading, error and empty states. Screenshots are disposable local artifacts. Visual review covered the desktop mixed grid, dark tablet chapter rows, keyboard target marker and a zoomed touch placement. With reduced motion, Space and ArrowDown announced position two of three, Escape cancelled, and click or touch placement moved the first chapter to third with focus following it. At 200% CSS zoom both viewports had zero horizontal overflow. The automated card check measured visible status against its background at 4.5:1 or higher in both views, checked keyboard focus after Escape and rejected nested controls.

## Migration and recovery

The optimized build passed `scripts/test-backup.ps1 -CheckReaders` from schema 16 into a fresh schema 16 installation, including both Readers and rejection of tampered backups. The schema 14 to 16 upgrade evidence below is from `9f5a150`.

**Pass** — [Windows rehearsal](../../../scripts/test-backup.ps1) with [Chromium Reader verification](../../../frontend/scripts/restore-reader.mjs). From the root in PowerShell 7.4 or newer with Docker Desktop, frontend dependencies, Playwright Chromium and free loopback ports 18445–18446, build a pre-Series mock from the baseline and run the rehearsal in a separate Windows PowerShell process.

```powershell
git archive --format=tar 292fbd5 backend frontend | docker build --target mock-runtime -t taotale-lism8-previous:292fbd5 -f backend/Dockerfile -
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/test-backup.ps1 -PreviousMockImage taotale-lism8-previous:292fbd5 -CheckReaders
```

A disposable schema 14 installation published both languages and saved two drafts. The stopped source passed the media check. The current build advanced it to schema 16. All original Reader fields, including IDs, transcript segments, Notes, cover, Favorites and active audio IDs, matched. Both recording hashes matched. Draft status remained null and published status started at `new`. Chromium restored a seeded 250 ms browser bookmark paused on the original origin.

The rehearsal placed a draft then a completed published item in each Series, set Series Topics, cover and Favorite, imported one empty Series and kept a Practice session active. The paired backup stopped the API and resumed it. Both Series payloads and Reader responses survived the restart. Restore used a new PostgreSQL volume, media root and port. The database digest, media verification, order, status, vocabulary and asset hashes matched. Both Readers showed chapter 2 of 2 with the original transcript and paused at zero on the new origin. Browser bookmarks are local. A repeated import returned its original counts with one resulting Series. Practice review replay, stale-version rejection, Undo and rejection of a tampered media checksum passed.

| Synthetic artifact | SHA-256 |
| --- | --- |
| Ordered database content | `686d3323ad287d9213f8a7df60e9cdb169caf04d42cc3b4b6da0681e3abbc2a2` |
| PostgreSQL dump | `cd2da977e2c56cabd3760759dbf62e6a6def5e53be8378028d09f66dc2120db2` |
| Media archive | `ecab88fd44b2aaf7a8714200e2994f7881d54250f9ab408e831d01697f32d26b` |
| Media checksum list | `e750fc03f82ff8b525aca3ae2033707824cf5a9fbfd35c3c440e32547eb68e21` |

## Acceptance register

Test names link to the suites where they are defined. Browser references use [S for management](../../../frontend/e2e/series.spec.ts), [L for Library](../../../frontend/e2e/library-series.spec.ts), [R for Reader](../../../frontend/e2e/reader-series.spec.ts) and [I for import](../../../frontend/e2e/import-library.spec.ts). The register covers the functional acceptance cases.

| ID | Result | Evidence and observed behavior |
| --- | --- | --- |
| AC-01 | Pass | S shared dialog and [TestSeriesLifecyclePostgres](../../../backend/internal/httpapi/series_integration_test.go). Empty creation, immutable language, independent cover, Topics and edit conflict. |
| AC-02 | Pass | S ordinary Editor and deleted parent. Draft and direct publish append once. Missing parent preserves user input. |
| AC-03 | Pass | S across pages and invalid append. Selection order survives search and a stale selection commits nothing. |
| AC-04 | Pass | S reorder handles and drag. Escape, no-op, invalid drop, pending writes, keyboard, pointer, touch and response loss. |
| AC-05 | Pass | S moves and removes, R mounted order, lifecycle database checks. Move appends, gaps close, draft text, identity and independent data survive. |
| AC-06 | Pass | S fresh deletion count and [TestSeriesTransactionsPostgres](../../../backend/internal/httpapi/series_race_test.go). Members survive, including rollback after a forced detach-all failure. |
| AC-07 | Pass | [TestSeriesBrowsePostgres](../../../backend/internal/httpapi/browse_integration_test.go) and L unified cards. Independent predicates, equal timestamps and UUIDs, stable ranking, clamping and visible availability. |
| AC-08 | Pass | Lifecycle and browse tests, L unified cards. Topic and Favorite changes stay independent. Manual status refreshes both cards. |
| AC-09 | Pass | [TestSeriesStatistics](../../../backend/internal/persistence/series_test.go), TestSeriesRecordingHealth and L unavailable audio. Mixed difficulty, draft exclusions, rounded progress and partial duration. |
| AC-10 | Pass | Statistics and L suggested chapter. Start, Continue and Read again use the published target. |
| AC-11 | Pass | R strict boundaries, chapter picker and stale draft. A draft blocks adjacency without preventing direct access beyond it. |
| AC-12 | Pass | R Notes guards and interrupted destination. Previous recording disposed, per-asset bookmark restored paused. |
| AC-13 | Pass | R mounted order and stale links. A second tab changes membership, current snapshot follows displayed UUIDs, new mounts refresh. |
| AC-14 | Pass | L playback on return and [TestWorkingRevisionPostgres](../../../backend/internal/httpapi/revisions_integration_test.go). Actual playback and end update confirmed card states. |
| AC-15 | Pass | R missing media, working revision race and status tests. Manual choice wins, late start cannot downgrade and a completion blocked across a pin swap is ignored. |
| AC-16 | Pass | R chapter revision, lifecycle and working revision tests. Changed source, recording and parent preserve item status. |
| AC-17 | Pass | [TestLibraryImportValidation and Limit](../../../backend/internal/httpapi/library_import_validation_test.go), I invalid JSON. Exact keys, Unicode, size, paths and retained input. |
| AC-18 | Pass | I UTF-8 document and [TestLibraryImportPostgres](../../../backend/internal/httpapi/library_import_test.go). Empty Series, nested order, batch boundary and later association. |
| AC-19 | Pass | TestLibraryImportPostgres. Two concurrent case variants create one Topic and two joins. |
| AC-20 | Pass | Import chapter and final receipt failures, plus live database constraint injection. No partial records. |
| AC-21 | Pass | Six concurrent same-key calls, changed bytes, expiry, I lost response and deliberate reimport. |
| AC-22 | Pass | Import database assertions. Draft rows, exact source, no synthesized audio, vocabulary changes or status. |
| AC-23 | Pass | [Database fixture](../../../testdata/q2/library-series.sql), lifecycle and validation tests. Reject invalid owner or language membership. |
| AC-24 | Pass | Same fixture and TestSeriesLargeOrderPostgres. Paired nulls, positive unique order, deferrable swaps and contiguous positions. |
| AC-25 | Pass | Transaction races, S second tab, import and revision tests. Opposite moves, append versus detach or delete, stale reorder and rollback. One writer wins each stale pair. |
| AC-26 | Pass | [TestSeriesMigrationPostgres](../../../backend/internal/persistence/series_migration_test.go) and populated schema 14 rehearsal. Existing rows, timestamps and pins preserved. |
| AC-27 | Pass | Paired restore and SQL digest checks above. |
| AC-28 | Pass | S, L, R, I and visual review above. Desktop and emulated tablet, both themes, keyboard, pointer and touch. |
| AC-29 | Pass | Full application regression suites, existing Library, Editor, Reader, audio and Vocabulary cases. |
| AC-30 | Pass | Reviewed migrations, contract, projection and routes against §23. Ordinary items retain status. Series derive progress on read. No Series audio generation, aggregate store, autoplay, export, AI or new service. |

## Cutover checklist

- [x] Resolve both bundle limits, rerun the affected release checks and record the passing results.
- [ ] Preserve the [M0 backup and schema 14 checkout](series-M0-M1.md). Quiesce writes and create a fresh paired backup with the matching installed build. Check media findings, manifest, database digest, free space and restore the pair in a separate project before cutover.
- [ ] Check the intended provider configuration locally, retain the original volumes and browser origin, then start the approved build. Confirm readiness, schema 16, counts, Topics and unchanged IDs.
- [ ] Open known Mandarin and Korean Readers, verify transcript, audio, Notes, Favorites, vocabulary and resume. Exercise draft, preview, publication, revision and Series management using disposable content.
- [ ] If validation fails, stop writes and preserve the failed installation. Restore the verified pre-upgrade pair with its matching checkout in a separate project. Compare digests and sample Readers before switching back. Never run an older binary against upgraded data or overwrite the only copy.
