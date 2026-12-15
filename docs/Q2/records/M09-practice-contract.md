# M09 Practice schema and API contract

**Revision 14 and the Practice API contract passed technical review.** The source baseline was `feafa41026a8650d21008872b6a5ab5cd12026df` at revision 13. The 14 operations in OpenAPI are marked `x-contract-only`. As each handler lands, remove its marker and exercise it through the Gin conformance suite. [Migration](../../../backend/db/migrations/0014_practice.sql) · [Canonical API](../../../backend/api/openapi.yaml) · [Generated TypeScript](../../../frontend/src/api/schema.d.ts)

## Storage and transaction boundaries

| Table | Durable identity and purpose |
| --- | --- |
| `practice_cards` | One live M08 checkpoint per vocabulary UUID and direction. The first effective rating creates it. Undo can remove it. Deleting the live vocabulary entry cascades to this table. |
| `practice_sessions` | Client-issued session UUID and canonical start-intent hash survive completion. A partial unique index permits one active or paused session per owner across languages. The current attempt, controller epoch, monotonic version and latest Undo checkpoint support recovery. |
| `practice_session_cards` | Fixed initial ordinal per session and unique historical vocabulary UUID/direction. Admission checks the live owner, language, revision and displayed content. An exclusion stores whether an initial attempt or a pending retry was excluded. |
| `review_events` | Attempt UUID, original mutation key and original assessment survive Undo. Corrections append to the same event. Prior review/due instants, local review date, timezone, before/after memory and displayed content preserve historical context after vocabulary deletion. |
| `practice_mutations` | Owner/key uniqueness, canonical intent digest, target, applied version and controller epoch identify a committed command during its retention period. The expiry index supports bounded cleanup. |

The session and selected-card foreign keys allow a Start transaction to preallocate both IDs and commit the complete selection together. Read and write the queue as rows. Store only the affected queue/memory delta in the Undo checkpoint. A session update consumes precisely one version. Rotating the controller token also advances its epoch. A terminal session with a closed final Undo window cannot reinstall one. Permanent early end cannot reopen.

The vocabulary trigger advances the content revision once when displayed spelling or meaning actually changes, including a clear. Ordinary CRUD, bulk status updates and Import all pass through this trigger. Later mutation handlers coordinate owner, vocabulary and session locks, invalidate the affected pending attempts, and commit those effects with the content edit. Distinct vocabulary UUIDs isolate deleted and recreated words.

The service must validate JSON snapshots against the M08 memory format and the versioned filter and Undo formats. Record the original effective instant and day basis on the event. On Undo or re-rating append a correction containing its mutation UUID, audit timestamp, effective rating (nullable), and the before/after evidence needed for the correction. The database preserves original fields and the existing revision prefix. The service must also verify live eligibility, attempt phase, exact controller token and expected version in the mutation transaction.

## Replays, expiry and authority

- Keep a committed receipt for **168 elapsed hours**. Cleanup should delete at most 500 expired rows per transaction in expiry order, with row locks and `SKIP LOCKED` for competing cleaners. Treat an expired row as expired even if the cleaner has yet to visit it.
- Within retention, the same owner/key and canonical intent returns the original applied version plus current session state. Include operation, durable target, expected fences, attempt and relevant input in the intent digest. A different intent with that key returns `409 IDEMPOTENCY_KEY_REUSED`.
- After expiry, resolve Start by its original session UUID and stored intent digest. An identical Start recovers that session, including a terminal one. An incompatible Start conflicts. A competing session’s controller token is private. An old Start or takeover can recover authority only while its issued epoch is still current.
- Every later command consumes the expected version. Takeover compares the observed version and controller epoch and issues a fresh token. Other commands present the current token. Reveal, rate and Undo also bind to the attempt UUID. An undone attempt retains its UUID and original review instant. Deliberate re-rating uses a new mutation key at the current version.
- On a lost response, retry the original request and key. A read of the session with `mutationKey` can return the applied version without granting control. Beyond retention, inspect the durable session/attempt and version. If attribution remains uncertain, surface that outcome and the current state. An old request cannot overwrite a later rating, takeover or Undo.

## Bounded responses for All

Summary and preview return counts. Start selects the full eligible set under the workflow’s rules and stores the stable order. The response, subsequent commands and recovery reads return progress plus at most the current attempt. A prompt may preload the current answer for immediate display on deliberate reveal. Keep that answer hidden from the visible and accessibility trees before reveal. A rating requires the durable revealed phase.

Results aggregate over the full session. Compute first recall and final recall against rated initial cards, recovery against initially failed cards, and rating distribution against rated initial cards. Zero denominators display as unavailable. Count excluded retries separately from excluded initial cards. The difficult-card list defaults to five rows, allows up to 100 per page and exposes the complete ranked list through an opaque version-bound cursor. A changed session version invalidates a stale page request.

## Verification

| Check on disposable PostgreSQL 18.4 | Result |
| --- | --- |
| Fresh startup | Applied revisions 1–14 and seeded the catalog. All five Practice tables were empty. |
| Populated revision 13 upgrade | Verified all prior row digests, including 30,026 vocabulary entries, 30,006 references, 30,003 Topic associations and two Import receipts. Compared vocabulary using all pre-existing columns. Every entry started at revision 1. All 13 migration history rows survived and all five Practice tables were empty. |
| Media preservation | A separate revision 13 fixture contained a published Library item linked to a cover image and audio asset. Revision 14 preserved the complete rows, linked UUIDs, and SHA-256 of both the PNG and MP3 on disk. |
| Integrity fixture | Passed on fresh and populated databases. Exercised content revision, scope rejection, single unfinished session, controller rotation, version rollback rejection, closed final Undo, correction history, receipt removal, and vocabulary deletion with retained history. |
| Restore | Wrote a completed session and corrected historical event to a private source, ran `pg_dump -Fc` and restored with `pg_restore --exit-on-error` into another database. Full snapshot SHA-256 matched at `a9f8a7f0150dfad494610707a98af5966da6797f7f3d9ea0d62c4d6cd8803378`. |

The independent reviewer found gaps in current-answer preloading, retry-exclusion counts and closed final Undo. All three were fixed. The reviewer checked the resulting DDL and contract, ran the OpenAPI conformance test independently and reported no remaining blockers. Human migration and data-integrity sign-off remains pending.

To reproduce the database checks, use the repository’s disposable `bash scripts/test-db.sh` harness. The revision 14 integrity fixture also runs individually against a migrated disposable database with `psql -X -v ON_ERROR_STOP=1 -f testdata/q2/practice-schema.sql`. It rolls its changes back. [Integrity fixture](../../../testdata/q2/practice-schema.sql) · [Full-table comparison](../../../scripts/backup-snapshot.sql)

The backend Go suite, vet, sqlc generation/vet/diff, OpenAPI lint and regeneration check, frontend typecheck and all 11 frontend unit tests passed. One initial combined PostgreSQL vocabulary/import regression run failed. The failing assertion was unavailable in the truncated output. Three subsequent runs passed, including two consecutive uncached iterations with verbose logging.
