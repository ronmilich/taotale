# M13 practice reviews

## Reveal and rating

Both commands require the current controller, version and attempt UUID of an active session. The server locks the session and verifies the live vocabulary UUID and content revision. Reveal changes the prompt to `REVEALED` and closes the previous Undo window in the same commit as its receipt.

Rate requires a confirmed reveal. One server instant supplies the review time, FSRS calculation and installation-local review date. The transaction writes the combined review event, direction-specific memory, exposure and retry state, session version, Undo checkpoint and receipt. An effective event with no previous review consumes one introduction. The response contains the next prompt or terminal state. [Rating transaction](../../../backend/internal/persistence/practice_reviews.go)

The dispatcher considers the next initial card and up to seven candidates per retry tier. The three most recent entries can block at most six directions. The seventh position therefore covers the first eligible retry even with both directions queued. Spacing uses the latest exposure across both directions. Terminal sessions report zero pending retries and retain deferred queue rows for correction. The version 1 Undo checkpoint records the previous exposure and the memory version written by the rating. The linked event supplies the prior memory, kind, card and original time. [SQL queries](../../../backend/db/queries/practice_reviews.sql)

## Lost responses

During the 168-hour receipt window, retry the same request with its original key. Compare `appliedVersion` with the returned session version. The first identifies the original commit and the second describes the current session. Continue from the returned session. Changed inputs with the same retained key conflict.

After expiry, read `GET /practice/sessions/{sessionId}?mutationKey=…`. If exactly one original review in that session matches the key, reconciliation includes `originalAttemptId` and `originalRating`. Match both to the outstanding rating. They describe the original assessment even if a later correction changed its effect. The applied version remains null. Missing or ambiguous evidence leaves the outcome unresolved. Inspect the authoritative attempt, phase and version before any further action. Every successful mutation advances the version, so delayed commands fail their original fences after cleanup. [OpenAPI contract](../../../backend/api/openapi.yaml)

## Verification

On disposable PostgreSQL 18.4, the lifecycle and review tests passed three consecutive runs. Triggers forced failures after each of the five rating writes and at deferred commit. Every failure preserved the revealed attempt and queue, with zero new reviews, memory, introductions or receipts. A failed reveal also preserved the prior Undo window.

The Mixed fixture compared all 40 ratings against the M11 dispatcher and M08 scheduler, including two retry tiers, 20 introductions and the exhausted Daily allowance. Other checks covered concurrent requests, replay after later commands, expired receipts, changed or deleted words, incompatible memory and clock rollback. A separate three-process restart check recovered the revealed phase and then the committed rating, next attempt, pending retry and Undo eligibility. [PostgreSQL tests](../../../backend/internal/httpapi/practice_reviews_integration_test.go)
