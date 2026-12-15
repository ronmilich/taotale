# M07 Vocabulary Import release report

**2026-12-11 · Gate B technical acceptance passed.** All 19 Import criteria passed on the running application or its production Gin handlers backed by disposable PostgreSQL. The Import Center runs independently of Practice. Human migration, data-integrity and UX sign-off remains pending. [Acceptance criteria](../specifications/taotale-q2-01-vocabulary-import.md#10-acceptance-criteria)

| Release component | Version tested |
| --- | --- |
| Application source | `3e18978ee4e04048c1ec63668b841809697a05f2` plus the M07 test and documentation changes |
| Database | Schema 13, including import execution migration 0012 and synchronization progress migration 0013. Native PostgreSQL 18.4 on loopback. CI pins PostgreSQL 17.11. |
| API | Gin under `/api/v1`, OpenAPI 3.1.0, document version 0.1.0. OpenAPI lint and generated TypeScript freshness passed. |
| UI | Frontend package 0.0.0, SolidJS 2.0.4, built Import route `import-HncXv50Q.js`. Gin served the production assets. |
| Test host | Windows 10 Pro 22H2 x64, Ryzen 7 2700X, Go 1.27.4, Node 24.19.0, pnpm 11.25.0, Playwright 1.65.1, Chromium 159.0.8154.6. |

## Acceptance evidence

The PostgreSQL tests call the registered Gin routes, including contract checks against OpenAPI. The browser cases use the built app on desktop (1440 × 960, light) and tablet (768 × 1024, dark). The evidence below identifies where a fault was injected.

| Criterion | Passing observation |
| --- | --- |
| VI-AC01 | Preview ran with read-only transactions and a SQL trace restricted to reads. All-table snapshots matched across bilingual example loading, editing, filtering, Topic selection, discard and reload. A second comparison matched across file upload and guarded reload. The paste/review browser case captured only preview POSTs and checked the original vocabulary after discard. |
| VI-AC02 | Before saving, the new word was absent. After saving, the database-backed lookup found it in Mandarin with status LEARNING. Unselected new words stayed absent. |
| VI-AC03 | A mixed confirmation left the unchecked existing entry identical. Checked updates preserved the original ID, display spelling, creation date, reading, status and reference provenance. The transaction tests also checked existing Topics. Schema 13 has no Practice memory to update. |
| VI-AC04 | The review editor omitted reading, cleared meaning, and supplied a new note in a single confirmed update. Lookup returned all three expected values after a lost-response replay. Go coverage checked null, omission, empty strings and supplied text for all optional fields. |
| VI-AC05 | Real lookups grouped composed/decomposed Café, nonbreaking and full-width whitespace under the same identity. The same spelling in Korean remained new. |
| VI-AC06 | Both occurrences stayed visible and the first valid new row started selected. Keyboard selection moved between occurrences. Gin rejected a confirmation containing both normalized identities. |
| VI-AC07 | Malformed JSON, invalid UTF-8, unpaired surrogates, invalid roots, empty arrays, disabled languages, 501 entries and over-budget bodies produced errors. Exact 500-row, 1,000,000-byte arrays passed preview and confirmation. Known-length and streamed requests exercised the envelope cap. |
| VI-AC08 | Unknown properties and invalid types produced row issues. Correcting an invalid row made it selectable. An untouched duplicate JSON property stayed invalid after another row was edited. The mixed batch successfully skipped an invalid row. |
| VI-AC09 | Editing a new spelling into an existing identity reclassified and deselected it. The existing spelling control was read-only. |
| VI-AC10 | New words received batch Topics. Existing associations changed only with append enabled. Adding an already assigned Topic worked at the ten-Topic limit. Overflow and a deleted Topic returned conflicts. |
| VI-AC11 | PostgreSQL faults at vocabulary insert/update, Topic association, receipt insert and deferred commit each rolled back the batch. The database contained neither a partial word/Topic change nor a receipt that could enqueue work. |
| VI-AC12 | A browser double-click sent one confirmation. Dropping its response after the commit and replaying the identical body/key recovered the same import ID. Concurrent same-key contenders yielded one result. Changed intent with that key returned 409. |
| VI-AC13 | Concurrent creation, a changed meaning, deleted/recreated identity and deleted Topic returned conflicts. Concurrent status changes survived. After a real 409 the browser retained the edit, refreshed the preview and used a fresh key for renewed confirmation. |
| VI-AC14 | The mixed receipt’s created-ID array contained exactly the new word. Updates-only returned NOT_REQUIRED. The read-only and rollback checks left no new receipt for the worker. |
| VI-AC15 | A database exception during item linking preserved the vocabulary and earlier committed cursor. Retry completed the remaining work. Terminating a competing worker’s PostgreSQL session rolled back its in-flight links. Restart completed the job once with exact counts. |
| VI-AC16 | The worker filtered by owner, language and created IDs. Cross-language items, drafts, later publications and unrelated words were excluded. Manual provenance survived. The singleton owner is enforced by the schema. Korean returned MATCHING_UNSUPPORTED with vocabulary saved. |
| VI-AC17 | The mixed browser result reported one create, one update and three skips. Scoped navigation and Import another worked. The browser retry case injected a failed **display response** and called the real retry route. The separate PostgreSQL worker test produced a genuine recoverable failure. |
| VI-AC18 | Both viewport projects checked review, edit and results focus, keyboard selection, Escape, dirty-navigation and reload guards, live status/alert semantics, and textual classifications. Human assistive-technology and UX review is outstanding. |
| VI-AC19 | Both built-in examples passed real preview. Browser clipboard checks verified the selected language’s reading guidance, supported fields and omission instructions. Request capture observed same-origin traffic and zero calls to Custom Lists or an AI provider. |

Backend evidence is in the [preview tests](../../../backend/internal/httpapi/vocabulary_import_preview_test.go), [confirmation tests](../../../backend/internal/httpapi/vocabulary_import_confirm_test.go) and [synchronization tests](../../../backend/internal/httpapi/vocabulary_import_sync_test.go). Browser coverage is in the [review](../../../frontend/e2e/import.spec.ts), [confirmation](../../../frontend/e2e/import-confirm.spec.ts) and [acceptance](../../../frontend/e2e/import-acceptance.spec.ts) suites.

## 500-entry benchmark

Each sample used a fresh browser context and unique words against one local app and a reused database. Input was 52,281 UTF-8 bytes, with 250 existing Mandarin words and 250 new words. The benchmark explicitly selected the 250 updates. Review timing ran from the Review import click through observation of all 500 rows and correct defaults. Save timing ran from the final click through focus on the saved-results heading. These wall times include Playwright interaction and assertion polling. Each sample also verified the create/update/skip counts and completion of synchronization. The benchmark database had no matching Library items.

| Viewport | Review samples (ms) | Median (ms) | Save samples (ms) | Median (ms) |
| --- | --- | ---: | --- | ---: |
| Desktop | 294, 256, 258 | 258 | 663, 568, 556 | 568 |
| Tablet | 260, 265, 278 | 265 | 541, 593, 618 | 593 |

All six samples passed. M07 specifies no latency threshold. The separate PostgreSQL boundary cases exercised the full byte limit.

## Migration, recovery and backup

Restored the populated revision 11 QA dump to a fresh database and started the current executable. All 13 pre-existing data tables matched their ordered, per-row digests after upgrade, including 30,024 vocabulary entries and 30,005 references. All 11 original migration records survived. Startup added migrations 12 and 13 and the receipt table was empty.

Confirmed a mixed import on the upgraded database with a Topic and a matching published item. The receipt reported one create, one update, one skip, one processed word, one matched item and one new reference. Stopped the app, ran `pg_dump -Fc` and restored into a separate empty database with `pg_restore --exit-on-error`. The full snapshot SHA-256 was `285e1c92797a174bd07ba35de7592b0464cde16f8258eab80d525847aac7da69` on both databases. Starting the app on the restore and replaying the original body and key returned the same completed receipt. The digest still matched after replay. This rehearsal covered PostgreSQL Import state. The existing paired backup procedure also covers media files. [Snapshot query](../../../scripts/backup-snapshot.sql) · [Paired backup and restore](../../../README.md#back-up-and-restore-on-windows)

## Reproduce the checks

From `backend`, run the following against a disposable `taotale_test` using `TAOTALE_TEST_DATABASE_URL` for the PostgreSQL tests. The no-database suite and vet can run first with the variable unset. The sync tests create private sibling databases. The repository’s Docker alternative is `bash scripts/test-db.sh` from the root.

```sh
go test -count=1 ./...
go vet ./...
go test -count=1 -v ./internal/httpapi -run '^TestVocabularyImport'
go test -count=1 ./internal/httpapi -run '^TestVocabulary(Postgres|ScalePostgres)$'
```

From `backend/db`, `sqlc vet` and `sqlc diff` passed. From `frontend`, the following checks passed. For browser checks, point `TAOTALE_E2E_URL` at the running disposable app serving `dist/client`. Run the first two browser commands for the full functional suite, then run the repeated benchmark.

```sh
pnpm api:check
pnpm typecheck
pnpm format:check
pnpm lint
pnpm check:ui
pnpm check:ui:test
pnpm test --run
pnpm build
pnpm test:e2e import-acceptance.spec.ts --grep 'copies and reviews' --workers=1
pnpm test:e2e import.spec.ts import-confirm.spec.ts --workers=1
pnpm test:e2e import-acceptance.spec.ts --grep '500-row' --repeat-each=3 --workers=1
```

For the all-table write check, take a snapshot immediately before and after the example cases on an idle fixture. Repeat around `import.spec.ts --grep 'loads a UTF-8'`. These cases do their own browser setup without seeding database rows. Run from the root with PostgreSQL connection settings pointing to that fixture.

```sh
psql -XAtq -f scripts/backup-snapshot.sql -o before.txt
# Run the selected browser cases here.
psql -XAtq -f scripts/backup-snapshot.sql -o after.txt
cmp before.txt after.txt
```

## Issues observed

- The first clipboard assertion compared Windows CRLF text with a textarea’s LF text. Normalizing line endings in the assertion fixed the check. Both languages passed on both viewports.
- The first restore fixture passed Mandarin text through a Windows native command argument. PostgreSQL received question marks and correctly reported zero matches. Supplying the fixture SQL as UTF-8 produced the expected match and reference.
- A pre-existing `Buffer` typing error in the cover-size browser test blocked the full frontend typecheck. The test now sends the same 1,000,001 zero bytes as a string. Typecheck and the desktop cover-limit journey passed.
- The separate `TestVocabularyMatchingPostgres` audio-publication regression again stopped before matching on Windows. Its audio generation recorded `STORAGE_PERMISSION_DENIED`, as in the M00 baseline. Import matching against persisted published items, worker recovery, vocabulary CRUD and scale all passed. The Linux Docker daemon was unavailable for a publication rerun on this host.
