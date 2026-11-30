# TAO-51 MVP acceptance and cutover

**Accepted and live on 29 November 2026.** The merged library became the default at `http://127.0.0.1:8080/library`. All three recordings, 260 timed phrases, two covers and 21 words were verified on that endpoint. [Owner acceptance](../02-taotale-decision-register.md#tao-51-owner-acceptance)

## Release candidate

The 29 November 2026 Windows release run used application commit `31143214a647add1a06fc5e112abd251e721f2dd`, version `0.1.0-dev`, schema revision **10** and OpenAPI SHA-256 `64d1eb7166e632f9763485229525861f203ca1b3c8d7623196bce56cd2b6ddde` (Git blob contents). The added Playwright scope check runs with the existing desktop and tablet projects. [API contract](../../../backend/api/openapi.yaml) · [Scope test](../../../frontend/e2e/shell.spec.ts)

The host ran Windows 10 build 19045, Docker Desktop with Linux amd64 containers, a Ryzen 7 2700X with 16 logical CPUs and 16 GiB RAM. The candidate used PostgreSQL 17.11, Go 1.27.4, sqlc 1.31.1, Azure Speech SDK 1.53.0, Node 24.19.0, pnpm 11.25.0 and TypeScript 7.0.2. The client used SolidJS and @solidjs/web 2.0.4, Solid Router 2.0.1 and Vite 8.3.8. Playwright 1.65.1 used Chromium 159.0.8154.6.

## Acceptance journeys

Numbers follow the product overview. The evidence also covers the preview, dirty-navigation, audio fallback and Iris journeys in the quality specification. [Product journeys](../01-taotale-overview-and-features.md#10-core-mvp-acceptance-journeys) · [Quality journeys](../12-taotale-quality-and-acceptance.md#5-critical-end-to-end-user-journeys)

| # | Journey | Evidence |
| ---: | --- | --- |
| 1 | Start and restart | Fresh Compose projects opened the Library directly. Migration and seed tests retained the owner and protected topics. Both live Readers reopened after restarting PostgreSQL and the API. |
| 2 | Create, generate, publish and read | One owner-approved Azure generation per language reached READY. Both MP3s downloaded, played through and retained their hashes after restart. The owner listened to both and confirmed that they sounded clear and complete. [Recording evidence](tao-50-azure-smoke.md#results) |
| 3 | Segmentation | Both locale strategies produced exact text spans. Fixtures cover newlines, punctuation, supplementary characters and invalid timing. The restored Reader checked 187 historical Mandarin boundaries against the rendered text. |
| 4 | Safe edits, previews and revisions | Editor and revision cases cover explicit save, discard and stay, failed saves, preserved line endings, preview claim and stale versions. Failed candidate generation, expired previews and rollback retain the prior published recording. |
| 5 | Favorites | Browser and database cases exercise favorite, filter, remove, stable ordering and failures. A fresh-volume restore retained the favorite state alongside the published audio. |
| 6 | Difficulty | Library, Editor and Reader tests cover metadata edits and filtering. PostgreSQL integration rejected `native`. The legacy snapshot had zero items requiring difficulty mappings. |
| 7 | Covers | Upload tests accept the size boundary at 1,000,000 bytes and reject 1,000,001 bytes and invalid images. Failed replacements retain the previous cover. Both oversized grandfathered covers decoded after restore. |
| 8 | Vocabulary and topics | Both live Readers retained their same-language vocabulary references. Browser and PostgreSQL tests cover selection, exact Mandarin matching, manual Korean links, Learning/Acquired edits, topic assignments and article deletion. |
| 9 | Provider failure | The fault rehearsal exercised generation failure and replay. Reader fallback preserved the original text through corrupt timing or a failed media fetch on both desktop and tablet. |
| 10 | Persistence and recovery | The database suite exercised worker interruption and a full media filesystem. The paired restore compared bilingual Reader and vocabulary payloads and recording bytes. A tampered manifest file was rejected. |
| 11 | Device and appearance | The quality suite exercises all five views in Iris light and dark, native controls, tablet selection, theme changes during playback, unclipped actions and retained form edits. [Viewport matrix](tao-47-48-quality-baseline.md#supported-viewport-review) |
| 12 | MVP scope | The browser gate checks direct access without login, Library/Vocabulary/Settings navigation, exactly two reading languages, client not-found pages for deferred routes and typed 404s for representative API paths. The UI dependency guard checks the installed frontend boundary. |

## Release gates

| Gate | Result on this candidate |
| --- | --- |
| NFR-01 | F7 metadata p95 in milliseconds was 21.7 for Library, 17.4 for detail, 23.1 for vocabulary and 18.9 for stats. Each met the 400 ms limit. |
| NFR-02 | Cold first usable p95 was 329 ms for Library and 281 ms for Vocabulary (limit 2,500). Reader text appeared in 246 ms for Mandarin and 242 ms for Korean (limit 2,000). |
| NFR-03 | Every timed phrase highlighted at 0.75×, 1×, 1.25× and 1.5× in both languages. Worst seek was 117.2 ms in Mandarin and 115.5 ms in Korean (limit 150). Highlight lag at sampled frames was 0 ms. |
| NFR-04 | Playback left the transcript mounted. Editor input-to-paint p95 was 33.1 ms. Across 20 navigation cycles the largest measured heap increase was 725,596 bytes and live DOM node growth was zero. |
| NFR-05 | Six archived Azure cases passed offline alignment replay. Both live recordings passed validation. Fault, malformed-audio and restored-media checks passed. |
| NFR-06 | Worker interruption recovered jobs and their original IDs. Database outage and migration checksum faults preserved the published recording after recovery. |
| NFR-07 | Editor and Reader tests exercised explicit save/discard/stay, native unload protection, stale writes, failures and retained input. |
| NFR-08 | Checked both bilingual synthetic data and the owner's merged library through fresh-volume restores. Row digests and media checksums matched. |
| NFR-09 | Host and origin policy, rooted file serving, loopback binding and synthetic privacy markers passed. Gitleaks found no leaks across 47 commits or in the packaged client and fault-run logs. |
| NFR-10 | Exact cover size limits, MIME/dimensions, invalid voices, language mismatches and UTF-16 source boundaries passed their browser, Go and database checks. |
| NFR-11 | Reviewed all 33 synthetic screenshots. The layout and native-control checks passed for the five MVP views, including Library loading, error and empty states. |
| NFR-12 | Reviewed Iris light and dark at 1280×800, 1440×960 and touch-emulated 768×1024. The layout checks covered overflow, visible actions and the last transcript line above the player. |
| NFR-13 | Concurrent submissions yielded one job and receipt. Replaying an interrupted or failed intent preserved its ID. A failed replacement kept the original recording playable. |
| NFR-14 | Measured 365/390 instrumented core lines (93.6%) and 338/436 condition outcomes (77.5%). Go, PostgreSQL and client tests and static checks passed. Coverage scope is defined below. |
| NFR-15 | Empty database migration, repeat seed, stable IDs, edited topics, migration checksum rejection and populated restore passed against PostgreSQL 17.11. |
| NFR-16 | Generation admission, one active target, bounded workers, rate-limit 429 responses and cleanup passed the worker, PostgreSQL and browser checks. |

F7 used 1,000 published items, 100 drafts, 10,000 words and 100 topics distributed across the two languages. Total gzip payload was 97,135 bytes of JS and 8,854 bytes of CSS. Samples, limits and screenshots are in `.work/tao51/quality/` on the release machine. Repeat with `python scripts/quality.py`. [Workload and method](tao-47-48-quality-baseline.md#workload-and-method)

### Test and audit counts

- **Browser and frontend.** All 72 Playwright cases passed across desktop and tablet with zero skips, retries or unexpected outcomes. The final scope assertion also passed separately in both projects. Vitest passed 10 tests in five files, and seven UI dependency guard fixtures passed. OpenAPI lint, generated client freshness, formatting, lint, TypeScript and production build passed.
- **Backend.** The Go race run passed 32 top-level tests and 141 subtests. Its 14 top-level skips comprised 12 PostgreSQL tests subsequently run against disposable PostgreSQL, the offline replay subsequently run with six recordings, and a subprocess-only worker helper. Generated sqlc output matched. Go formatting, module verification, vet and Staticcheck v0.8.2 passed. Both the explicit-project and configured-project Windows backup rehearsals passed, including rejection of altered checksum lists.
- **Coverage.** Measured the pure Go alignment, fingerprint, segmentation, sourcetext and vocabmatch packages. The line count takes the union of source lines intersecting a Go coverage block with statements, omitting comments, whitespace and standalone braces/parentheses. A hit requires an executed block on that line. The same profile covered 352/377 statements. Gobco v1.3.4 counted true/false condition outcomes on instrumented copies of those five packages (133/204, 40/46, 138/156, 10/10 and 17/20 respectively). Database, worker and UI integration tests have separate results above. [Gobco measurement method](https://github.com/rillig/gobco)
- **Dependencies.** The production pnpm audit reported zero known vulnerabilities. Govulncheck v1.10.0 reported zero reachable advisories for the server, importer and tagged Azure helper, with three advisories in required modules outside the imported packages. The Go license inventory contained 18 MIT, seven BSD-3-Clause and one Apache-2.0 dependencies. The Windows pnpm inventory contained 41 MIT, three ISC, two MPL-2.0, one Apache-2.0 and one BSD-3-Clause packages. The native Speech SDK and bundled font have separate terms. [Scan commands and license notes](tao-49-fault-verification.md#dependency-scans)

## Migration and rollback evidence

The owner confirmed that the November 25 Mandarin Reader snapshot is the final legacy source and requested a merge with the existing TaoTale library. The original and converted backups compared equal for one owner, 11 topics, two published items, two pinned recordings, two covers, 20 words, 21 vocabulary references, two article–topic links and five word–topic links. Four media files matched their database checksums. Chromium checked both recordings, all 187 timed phrases and both covers on the restored import.

| SHA-256 | Converted November 25 library | Fresh bilingual restore rehearsal |
| --- | --- | --- |
| Database row digest | `3ba3a9a9d7a4d4db861d1597bb23595d6fb57a0b0cc6e3c6efe2bc60802a7546` | `4fecc60cd9981ca24096593ab4640126cc60b39127f061d307af9e2aaa4f02eb` |
| PostgreSQL dump | `7c889867bd629edec81e78eb0706a8231f2266c24539c6ccfacb622c7ae9391c` | `c75df523df2cc2a4aa8238dbeda6582a3717fbc6cf975adf7223f482ce69a077` |
| Media archive | `6cf877a99e5c95835d92b1006a15a540db2c3af09c6b4cc1bc46223194be86fb` | `12f37dbb3500918e0e2e5532f8e9abae2ff4850912e820cb0d13287e58740496` |
| Media checksum list | `ac3c52ef894e006f571eff603e9e274dd87da8a4d673444e30efef10f441f6c1` | `17c1568fec56e383b5c3cbc64cb6142d397b5a4cd42de79c072c9a283231bb95` |

Keep the original verified Mandarin Reader dump and media together. Their SHA-256 hashes are `538931e74f7e2ff0ef5a7dbb412554a8138ad324943d2f536192c963348bc7dd` and `8cd98f2351d9ddeb99e9cce7a1ca8496f4ada78a1ccc6a76ac028b37a6b82cdb`. The legacy verification timestamp is 25 November 2026 at 19:00:17 UTC. [Original restore](tao-01-legacy-inventory.md#restore-verification) · [Legacy rollback procedure](tao-46-legacy-rehearsal.md#rollback)

### Merged library

The pre-merge TaoTale backup is `Documents/TaoTale-20261129-221617-f3c733fc`, with database row digest `5cacd0df323e3427aa4e7bb2d13288e4cb5078ddb9edabe29a1837700e1953f9`. The two libraries had disjoint article IDs, article texts and normalized vocabulary keys. The merge kept the imported owner's ID and eight protected topics. The other library's eight default topics still matched the seed and had no attached rows. Its article, recording, generation, two receipts, word and reference kept their IDs and timestamps, with ownership mapped to the single imported owner and the new generation ordered after the historical pair.

Both sources' API payloads and media bytes compared equal to the merged result. The fresh restore contains **three articles, 21 words, 22 vocabulary references, three recordings, two covers and 11 topics**. In Chromium, all three recordings played, all 260 timed phrases agreed with the source offsets and both covers decoded. The restore reported zero integrity findings.

| Merged backup in `Documents/TaoTale-20261129-222112-a5a5004d` | SHA-256 |
| --- | --- |
| Database row digest | `f63952415f0b5230de9b2bb0a39241a93a10e9abc9f8b5bf93dbd4258797205d` |
| PostgreSQL dump | `df41d615b0c8fd4792f090e8c6a3db654fb0904fb034f94a85f649c027a0e8e6` |
| Media archive | `a330eaed3130b581be5a072f80447cf0b305cf36db65336e4eb389f1667701f1` |
| Media checksum list | `87e4b14dd70de0e04329517fc2134a1bf46ea86bcd038e75480418ce2c3c961a` |

## Daily operation and rollback

The previous default stopped accepting writes at 20:26:34 UTC. Its final paired backup, `Documents/TaoTale-20261129-222635-be3d26a4`, matched the database row digest and per-file media checksum list used for the merge. At 20:26:54 UTC the normal launcher served the accepted library on port 8080, both services were healthy, and the production Azure runtime reported ready. The original volumes and source backups are retained.

The accepted installation now uses Compose project `taotale` with volumes `taotale_postgres` and `taotale_media`. The rename copied and checksum-verified both volumes from the original cutover project before testing playback on port 8080. The original cutover volumes are retained. The local `infra/.env` selects `taotale` through `COMPOSE_PROJECT_NAME`. From the repository root, `.\taotale.cmd` opens the service on port 8080 and `.\taotale.cmd stop` stops it. The Settings backup command resolves the same project as the launcher. [Windows backup instructions](../../../README.md#back-up-and-restore-on-windows)

To return to the one-article TaoTale library:

1. Stop editing and run `.\taotale.cmd stop`. Keep the merged volumes. Start its database and wait for readiness with `docker compose --env-file infra/.env -f infra/compose.yaml up -d --wait db`.
2. Save a paired backup of the merged state with `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/backup-data.ps1 -Backup`. Retain its printed folder to recover any edits made since cutover.
3. Set `COMPOSE_PROJECT_NAME=taotale-backend` in `infra/.env`. Run `.\taotale.cmd` and verify the previous library and its recording at `http://127.0.0.1:8080/library`. To select the merged volumes again, stop the previous project and set `COMPOSE_PROJECT_NAME=taotale` before running the launcher.

To resume the original Mandarin Reader application, use its original configuration and the paired November 25 legacy backup. [Mandarin Reader rollback procedure](tao-46-legacy-rehearsal.md#rollback)

## Known limitations

The supported release configuration is local Windows with Docker Desktop and Chromium desktop/tablet. Manual generation uses a single Azure output for up to 1,500 UTF-16 units. Korean vocabulary collection is manual. New covers are capped at 1,000,000 bytes. The owner has reported a missing vocabulary hover popup, requested a Library header change and a larger cover limit, and asked for clarification of the Reading and Reading System fields. [Bug report](../issues/bugs.md) · [Requested changes](../issues/issues.md) · [Field question](../issues/questions.md)
