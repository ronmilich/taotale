# Q2 vocabulary integration audit and contract review

Baseline commit `49d0bccf4d852c6b255312ec5dddef0f3e1bd3ef`, schema revision 11. Gate A covers VI-01–03/06/08 and the mutation boundary for VP-15/16.33. The OpenAPI operations are contracts for M02–04. Both feature specifications and the Q2 implementation plan are linked from the [Q2 index](../README.md).

## M00 repository and dependency ledger

| Area | Repository evidence and decision |
| --- | --- |
| Identity and owner | Migration 0009, `db/queries/vocabulary.sql`, and `persistence.NormalizeVocabularyWord` use the singleton user, language, and case-sensitive NFC key with Unicode whitespace collapsed. Display spelling retains internal whitespace and normalization form after outer trim. Use the same normalizer and unique constraint at confirmation. |
| Fields and language | The HTTP vocabulary handlers, database checks and UI support 120 code points after trimming for the word, 160 for reading, 300 for meaning and 5,000 for note. VI §5 explicitly delegates to actual limits, so the import uses 120. UTF-8, surrogate and NUL checks apply. `tts.SupportsLanguage` recognizes zh-CN/ko-KR. Validate the selected language against enabled catalog data as well. |
| Reading decision, 2026-12-10 | The owner approved keeping the single `reading` field retained by migration 0011. The VI-03 definition, examples, prompt, OpenAPI and row validation agree. A legacy `readingSystem` property produces a correctable row issue. The Mandarin UI label is Pinyin. |
| Topics and edits | Ordinary PATCH replaces supplied Topic membership. `lockVocabularyTopics` verifies ownership in UUID order. Import takes the union under lock only for opted-in updates. Pass only missing associations to the insert helper. Enforce the limit of ten on the union, including concurrent edits. |
| Writes | `internal/persistence/vocabulary.go` exposes independently committing CRUD. Inside one caller-owned pgx transaction, use `queries.New(tx)`, `insertVocabularyWithTopics`, `UpdateVocabulary` with explicit set flags, and the locked Topic helpers. Keep detail reads and item linking in the CRUD wrapper. Bulk status/delete already locks the complete owner/language selection in ID order. |
| Synchronization | `vocabulary_sync.go` and `db/queries/vocabulary_sync.sql` lock a published item and match its source with exact display spelling. Mandarin only. Full reconciliation also removes obsolete automatic provenance across the item. M04 needs an owner/language **and created-ID** predicate and scoped upserts. Full reconciliation would alter unrelated links. Preserve manual linkage. The existing return is matching IDs per item, not newly inserted reference count. Report only counters measured from committed work. |
| Receipts and workers | Migrations 0003/0006 constrain existing receipts to audio generations or publication. Generation workers assume audio state, leases and assets. Reuse transaction/claim patterns, not those records or audio queues. The offline legacy importer is a separate database migration tool. |
| UI | `frontend/src/features/vocabulary/WordFields.tsx`, `words.ts`, TopicChoices/TopicDropdown and style classes supply existing editor and picker primitives. Solid 2 and `scripts/check-ui.mjs` enforce the local UI boundary. An import editor must carry presence separately from input text. No independent package or client-side vocabulary store is needed. |
| Tests | `internal/httpapi/vocabulary{,_sync}_integration_test.go` cover real CRUD, selection, identity, provenance, matching and scale. `contract_test.go` checks actual Gin routes and responses. `scripts/test-db.sh` creates a fresh PostgreSQL volume, migrates, exercises and restores it. Existing tests do not exercise import idempotency, scoped sync or Practice races. |

### Transaction ordering and Practice integration

M03 reserves the import key first, locks selected owned Topics in UUID order, then locks existing vocabulary rows in UUID order and rechecks metadata. Insert new identities in normalized-key order. Handle a uniqueness violation as a conflict on the whole selection. Ordinary Topic replacement must follow the same Topic-before-entry order. Item-based operations lock the Library item first. Confirm never locks items or performs matching. A separate sync transaction locks its item before vocabulary, verifies that each created ID still exists in the same language, and upserts provenance for those IDs.

In M09/M15 introduce an entry content revision. Under the entry lock, compare old and final display word and meaning with null-safe equality. Increment on an actual change or clear, including a display-only spelling change. Keep updates to status, reading, notes or Topics independent. For future Practice mutations that touch sessions, acquire the same owner coordination lock first across rate/Undo, ordinary/bulk content mutation and import, then lock vocabulary before session/card rows. Recheck the live revision before committing a rating. Invalidate remaining attempts and affected Undo eligibility transactionally. Deletion removes live memory and preserves historical UUIDs and snapshots. Recreating a word receives a new UUID.

AT-24 should exercise a mixed selected batch, a missing meaning and a missing reading, a concurrent manual status change, and a forced rollback. New entries start LEARNING. Create ACQUIRED test data through ordinary status edits. Selection reads committed vocabulary on the next Start and keeps the active session fixed. Only a first effective rating creates memory and consumes an introduction. Metadata changes preserve past ratings and memory. A sync retry touches only synchronization state and links.

## M01 concurrency, transport and recovery

The preview envelope carries the raw `entries` array directly. The client checks original paste/file UTF-8 bytes before parsing, including surrounding whitespace. The server measures the raw JSON array token, including internal whitespace, before decoding individual values. Limit both to 1,000,000 bytes and 1–500 rows. The client keeps the full original row order on re-preview, including excluded rows. Zero-based row IDs therefore survive editor changes, filtering and sorting. Return independent database and input collision facts, even for a row classified invalid. The client retains its submitted values by row ID.

Confirm sends only selected rows. For the entry budget, sum the raw `entry` token lengths plus two brackets and one comma per adjacent pair. Use compact JSON for transport, with no double-encoded array or echoed database metadata. The 1,250,000-byte POST cap accommodates 500 update wrappers (row index, action, UUID, 64-hex token) plus ten Topic UUIDs and the outer object. Both known-length and streamed bodies have a hard cap. Other routes, including sync retry, retain the ordinary 100 KiB limit. Reject non-unique/out-of-range row IDs, repeated normalized keys, invalid input, or a reviewedCount smaller than the selection. Count skips as reviewedCount minus selected rows.

For existing rows return the current entry and a versioned snapshot digest. Compute SHA-256 over a deterministic, fixed-order JSON tuple of version, owner ID, language, entry ID, normalized key, display word and nullable editable metadata. Compare after locking. Distinguish null from the empty string. Include the expected ID separately to catch deletion/recreation. Exclude status, timestamps, references, Topics and all SRS state. Recheck current Topic union/limit while locked. An UPDATE never assigns word, key, status or historical fields. A CREATE that collides never becomes an UPDATE.

### Physical design for M03/M04 review

One proposed `vocabulary_import_executions` row acts as receipt and work record. Use a UUID primary key, owner FK, language FK, unique (owner, idempotency key), SHA-256 intent hash, immutable created UUID array, actual created/updated/skipped counts, creation time, sync state, retry/lease fields and measured progress. Constrain counts to nonnegative values summing to at most 500 and array cardinality to created count. Keep created IDs after later word deletion. Add a partial index for claimable work. Persist no raw source, rejected rows or candidates. Review DDL, constraints, claim/recovery and migration on the populated fixture before M03.

Hash a versioned canonical intent containing language, reviewedCount, selected rows sorted by immutable row ID, expected action/ID/token, presence-aware fields, sorted distinct Topic IDs and append opt-in. Reject duplicates before ordering. Normalizing spelling for lookup must not erase differences in submitted display data. The first successful transaction commits the key, vocabulary, associations, immutable counts and pending work together. A failed transaction rolls all of them back. A concurrent caller for the same owner/key waits for its outcome, then compares hashes before revalidating mutable vocabulary. Keep successful receipts for the life of the local database. Identical replay returns the same import ID/counts with current sync state, even after edits or deletion. Different intent returns 409 IDEMPOTENCY_KEY_REUSED. After an uncertain response the client retains the original key and reviewed request until reconciliation. A known conflict requires re-preview and a fresh confirmation.

Updates-only executions are NOT_REQUIRED. M04 uses a PostgreSQL transaction lock to claim new-ID work after confirmation. Each transaction commits the current item's links and cursor together, and PostgreSQL releases the lock on connection loss. An unsupported language produces an explicit MATCHING_UNSUPPORTED result. Retry reads the owner-scoped execution and requeues eligible unfinished work. Identical confirmation replay returns the current status.

## Verification on 2026-12-10

The local run used a fresh, password-protected PostgreSQL 18.4 cluster bound to loopback, a separate media root and database `taotale_test`. The project CI image is PostgreSQL 17.11. The baseline source was exported with `git archive` at the commit above. FFmpeg was supplied on the test PATH. The normal Go suite skips database tests without `TAOTALE_TEST_DATABASE_URL`, so the database runs below were performed separately.

| Check | Result |
| --- | --- |
| Backend `go test -count=1 ./...` | Passed on the baseline and M01, including the import contract, presence, metadata token and body-limit tests on M01. `go vet ./...` passed on M01. |
| PostgreSQL `go test -count=1 ./internal/httpapi -run '^TestVocabulary(Postgres\|ScalePostgres)$'` | CRUD and the 10,000-entry scale fixture passed on baseline and M01. |
| Baseline `TestVocabularyMatchingPostgres` | Failed on Windows before matching. Audio generation returned `STORAGE_PERMISSION_DENIED` after FFmpeg was added. Reproduced with normal user permissions. The full publication-to-matching journey remains unverified on this host. |
| Fixture and matching | Applied `testdata/q2/vocabulary-baseline.sql` to the migrated disposable cluster. It contains matching spellings in two languages, an ACQUIRED entry with nullable metadata, an entry missing meaning, a Topic association and a published item's dual-provenance reference. Two POSTs to the real item vocabulary sync route each matched two Mandarin entries. GET returned exactly two entries and preserved the ACQUIRED entry's manual and automatic provenance. |
| Frontend `pnpm api:check` and `pnpm test --run` | Passed on baseline and M01. The generated TypeScript contract is current. All 11 frontend unit tests passed. |
| Frontend `tsc --noEmit` | Both baseline and M01 report TS2591 in `e2e/library-media.spec.ts:61` for the Node `Buffer` global. |
| Populated restore | Restored a PostgreSQL custom-format dump into a second database on the isolated cluster. Ordered vocabulary entries, vocabulary references, Topic memberships and migration history matched the source. |

To reproduce with the repository's disposable Docker harness, run `bash scripts/test-db.sh` from the checkout. The harness loads the Q2 fixture before its backup/restore comparison. For a standalone PostgreSQL fixture, prepare a fresh `taotale_test` database using the normal schema migration and seed, then run `psql -X -v ON_ERROR_STOP=1 -d taotale_test -f testdata/q2/vocabulary-baseline.sql` against that isolated instance. The fixture checks the database name and inserts its fixed IDs atomically.

## M02 read-only preview verification

`POST /api/v1/import/vocabulary/preview` is registered in Gin. It uses the existing vocabulary validator, checks the enabled language in PostgreSQL and loads normalized keys and their Topics in one read-only snapshot. Row IDs are zero-based source indices. The first valid occurrence of each new key is selected by default. Invalid rows can carry a collision group and a database match when their word has a valid identity.

`TestVocabularyImportPreviewPostgres` passed on disposable PostgreSQL 18.4. It exercised re-preview after an edit, both duplicate facts on the same row, cross-language isolation, a disabled catalog language and 500 valid rows at exactly 1,000,000 UTF-8 bytes. The connection defaulted to read-only and tracing showed only the transaction boundaries and SELECTs. `TestVocabularyImportPreviewRequest` verified rejection of 501 rows, invalid JSON, duplicate envelope fields and one byte over each cap for both known-length and streamed requests. The Go suite, `go vet`, OpenAPI lint and generated TypeScript check passed.

## M03 atomic confirmation

Implemented against commit `69cfd813b4c9980a89f13ca42e9235453ef4ae8f`. Migration 0012 adds one permanent execution row per successful owner/key pair. A transaction-scoped advisory lock serializes contenders for the key. Under READ COMMITTED, the next query sees the winning receipt. An identical canonical intent returns the original counts and current sync state. Changed intent returns 409. A fresh confirmation locks the enabled language, chosen Topics and matching vocabulary, then commits metadata, Topic associations, immutable created IDs and the receipt together. Executions with new words start PENDING. Updates-only executions start NOT_REQUIRED. Worker claiming, progress and retry belong to M04.

| Verification on disposable PostgreSQL 18.4 | Outcome |
| --- | --- |
| Migration | Fresh startup applied revision 12 and served two identical HTTP confirmations with one receipt. A populated revision 11 upgrade preserved the full-row digest of all 50,029 existing vocabulary entries and started with zero import executions. |
| Mixed selection | Used the real preview response to confirm a create and an update with one skipped row. Checked omission, null and empty string, original spelling, status, creation timestamp, reference provenance, owned Topic union and the exact new-ID list. |
| Concurrency and recovery | Same-key identical requests returned one result. Different intents competing for one key produced one winner. Different keys competing for an identity produced one creation. Blocked writers verified stale meaning rejection, status preservation and concurrent create conflict. Replay after edits and deletion returned the original result with current sync state. |
| Rollback | Injected PostgreSQL exceptions at entry insert, entry update, Topic insert, receipt insert and deferred commit. Each failure restored the existing word and its Topics, removed the new word and left zero receipt or pending sync work for the key. |
| Bounds and restore | Confirmed 500 new entries at exactly 1,000,000 source bytes. A custom-format dump restored to a separate database matched the full digest of all 14 receipts, including 507 created IDs. |

Ran `go test -count=1 ./...`, `go vet ./...`, the PostgreSQL import confirmation, preview, vocabulary CRUD and scale tests, `sqlc vet`, `sqlc diff`, `pnpm api:check` and all 11 frontend unit tests. All passed. An independent code and migration review checked the final changes and reported no outstanding findings. Human migration and data-integrity sign-off remains pending.

## M04 post-commit synchronization

Migration 0013 adds progress and failure tracking to the existing import receipt. The backend starts polling at launch. One database-wide transaction lock covers each Library item. Links and the item cursor commit together. Connection loss releases the lock and rolls back the current item, so startup can resume PENDING and PROCESSING receipts from the last committed cursor. Each receipt scans same-owner, same-language items published by confirmation time. It reuses the exact Mandarin matcher and restricts matching to the original new-word IDs.

The retry route requeues recoverable failures from the saved cursor. Three failed attempts exhaust the retry budget. Korean imports return MATCHING_UNSUPPORTED and keep their saved vocabulary. Confirm replay and retry both return the same receipt. Matching-item and created-reference counts reflect committed work, with manual-link upgrades counted as matches. The completed word count measures imported IDs still present at completion.

| Verification on disposable PostgreSQL 18.4 | Outcome |
| --- | --- |
| Live upgrade and startup | A revision 12 backend recorded a pending confirmation. The revision 13 backend started, completed the work, and replayed the original import ID with one processed word, one matched item and one new reference. |
| Scope and partial failure | Confirmed a mixed batch, then forced the second item to fail after the reference writes. Retrying kept the first item's progress, preserved manual provenance and skipped a deleted and recreated word. Drafts, later publications, other languages and words outside the receipt stayed outside the work. |
| Restart and concurrency | Started two workers, blocked one after its reference insert and terminated its database session. The uncommitted reference rolled back. A restarted worker resumed the saved cursor and the final counts matched the two committed references. |
| Retry and regressions | Verified unsupported matching, updates-only imports, repeated retries, the failure limit and ordinary item matching. The Go suite, PostgreSQL confirmation and preview, vocabulary CRUD and scale tests, `go vet`, sqlc checks and OpenAPI checks passed. |

## M05 Import Center and editable review

Added `/import` to the main navigation. The page reads the active language as its initial choice and keeps the import language and draft in memory. The review retains raw JSON for untouched rows, so editing one row preserves duplicate properties and other errors elsewhere in the batch. Corrections use the live preview API, and selections carry forward only while their reviewed identity and metadata snapshot still match. Batch Topics use the existing picker controls.

All four Playwright checks passed against the built frontend, running backend and disposable PostgreSQL 18.4 on desktop and tablet. The checks covered keyboard selection, duplicate exclusion, correcting an invalid row, changing a new spelling into an existing duplicate, Topic opt-in, UTF-8 upload, discard, language reset and the reload guard. Request capture found only preview traffic among import POSTs, vocabulary lookups showed the fixture words were untouched, and the database held zero import execution receipts.

The frontend build, lint, UI boundary, OpenAPI check and 11 unit tests passed. The existing typecheck error for the Node `Buffer` global in `e2e/library-media.spec.ts` remains. Confirmation and results UI belong to M06.

## M06 confirmation and results

Confirmation sends the selected rows, expected actions, duplicate snapshots and batch Topics. A review stays locked during confirmation and while the outcome is unknown. Recovery reuses the exact serialized request and its UUID for the lifetime of the open page. A definitive conflict retains the reviewed input and offers a fresh preview. Changed identity and metadata snapshots require reselecting the affected row before the next confirmation.

The results page uses the committed receipt for create, update and skip counts. It displays synchronization separately and refreshes queued or processing jobs through same-key receipt replay. A retry uses the synchronization route. The result links to Vocabulary in the import language and offers a fresh import.

Ten Playwright cases passed on desktop and tablet against the built frontend, the running backend and disposable PostgreSQL 18.4. The mixed-batch test committed to PostgreSQL before dropping the first response, verified the pending and recovery controls, and replayed the original intent. The stale-review case caused a real 409 and reconfirmed with a new key after refreshing. The synchronization UI case supplied a failed view of a real receipt and verified that retry reached the dedicated API route. The database contained six receipts, one per successful confirmation across both viewports. Build, lint, UI boundary, OpenAPI and 11 unit tests passed. The pre-existing `Buffer` type error in `e2e/library-media.spec.ts` still blocks the full typecheck.
