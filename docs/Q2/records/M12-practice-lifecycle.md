# M12 practice session lifecycle

Start admits one active or paused session per owner across all languages. It stores the configuration, selected card snapshots and ordinals, first attempt UUID, phase, and controller in one transaction. The same commit closes the preceding session’s final Undo window. An empty selection or a failed commit leaves that window available. Paused sessions retain their place indefinitely. Manual end permanently clears pending attempts and closes Undo.

## Recovering a session

1. Use `GET /practice/sessions/current` to find the unfinished session. Use `GET /practice/sessions/{sessionId}` to load a known session, including a terminal one. Both reads are available to an observing tab.
2. If a command response is lost, read the known session with `?mutationKey=<original-key>`. A populated `reconciliation.appliedVersion` confirms the command committed at that version. The session in the response reflects its current state. A null applied version leaves attribution unresolved.
3. During the 168-hour receipt window, resending the exact command and key returns its original applied version and current session state. After expiry, the original Start can still recover version 1 and the same session, even after completion or a later admission. A matching Start under a fresh key grants read access. Only the original Start or a retained takeover replay can recover its issued token, and only while that controller epoch is current.
4. After a stale version or controller conflict, reload the session. A deliberate takeover requires its observed version and controller epoch. A successful takeover rotates the token and advances both counters. If a lifecycle receipt has expired and the outcome is uncertain, show the recovered state and ask the user to choose any further action. Submit that choice with a fresh key and current version.

## Verification

The PostgreSQL integration tests exercised concurrent cross-language Start, concurrent same-key pause, stale controllers, prompt and revealed recovery, permanent early end, explicit results closure, and Start replay after completion and receipt deletion. A forced receipt-write failure rolled back the whole admission and preserved the previous Undo window. All three tests passed three consecutive runs. [Lifecycle integration tests](../../../backend/internal/httpapi/practice_sessions_integration_test.go)

A separate process-restart check paused a Daily session, stopped the backend, started a fresh process on the same database, and added vocabulary. The recovered session matched the paused state, replay returned the original Start version and controller, and resume preserved the original attempt and progress.
