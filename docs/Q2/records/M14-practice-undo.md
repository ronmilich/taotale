# M14 practice Undo and correction

Based on M13 at `5d6dd1c`. This implements the correction rules in VP-11.23–25, VP-12.23–28, VP-13.19–20 and VP-15.20–26 using the existing revision 14 schema.

## Undo window

Send the session's `undoAttemptId` as `attemptId` to `POST /practice/sessions/{sessionId}/undo` with the current version, controller token and a fresh idempotency key. Undo is available before the next answer is revealed and on immediate completion results. A pause preserves the window until resume. Takeover transfers authority. Revealing the next answer, leaving results, admitting another session or ending early closes the window. Only a completed session with an open window can reopen from results. [API contract](../../../backend/api/openapi.yaml)

The [Undo transaction](../../../backend/internal/persistence/practice_undo.go) verifies the target review, queue checkpoint, live vocabulary revision and direction-specific memory. It revokes the effective rating, restores prior memory or removes the first memory, and restores the rated slot's pending kind and previous exposure. The next prompt still occupies its original queue position. Progress, retry budget, failures and introductions follow effective rows. The controller stays current and the session version advances.

Word or meaning changes and deletion cause a `VOCABULARY_CHANGED` conflict without rewriting confirmed history. M15 covers automatic exclusion and advancement during vocabulary mutations. Reading and status edits leave the correction available.

## Re-rating and recovery

Rate the restored revealed attempt with a fresh key at its new version. The [rating transaction](../../../backend/internal/persistence/practice_reviews.go) uses the original instant, local day, timezone and sequence. Repeated corrections add no spacing between attempts. Each [revision](../../../backend/db/queries/practice_reviews.sql) records the key, audit time, resulting version, previous and new ratings and memory snapshots on the same review row.

Retry a lost response with the original request and key during receipt retention. After expiry, read the session with `?mutationKey=…`. For a unique matching revision, compare `reconciliation.correction` with the intended attempt, expected version plus one, and rating. A null rating identifies Undo. The original rating remains available by its own key. Missing or ambiguous evidence leaves the outcome unresolved. Use the returned current session for subsequent decisions.

## Verification

All 19 Practice PostgreSQL tests passed three consecutive runs on a disposable PostgreSQL 18.4 cluster. The [Mixed queue test](../../../backend/internal/httpapi/practice_reviews_integration_test.go) reversed and corrected 40 assessments across both retry tiers and compared the resulting queue and memory against the reference implementations. The [Undo tests](../../../backend/internal/httpapi/practice_undo_integration_test.go) covered allowance restoration, repeated revisions, expired receipts, takeover, closing boundaries, concurrent admission, concurrent meaning edits, deletion, invalid checkpoints and deferred commit failures. The [database harness](../../../scripts/test-db.sh) includes the new suite.

| Directory | Passing checks |
| --- | --- |
| `backend` | `go vet ./...`, `go test -count=1 ./...` with FFmpeg on PATH |
| `backend` with disposable test database | `go test -count=1 ./internal/persistence -run "^TestPostgresMigrateAndSeed$"`, `go test -count=3 -v ./internal/httpapi -run "^TestPractice.*Postgres$"` |
| `backend/db` | `sqlc vet`, `sqlc diff` with sqlc 1.31.1 |
| `frontend` | `pnpm api:check`, `pnpm typecheck` |

Independent review and human data-integrity sign-off remain pending.
