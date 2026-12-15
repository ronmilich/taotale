# M15 Vocabulary and Practice integration

M15 and M16 build on `dadc03b` and reuse schema revision 14. The [shared mutation code](../../../backend/internal/persistence/practice_vocabulary.go) takes the owner and mutable session locks before [ordinary edits and deletions](../../../backend/internal/persistence/vocabulary.go) or [an import confirmation](../../../backend/internal/persistence/vocabulary_import.go) locks existing vocabulary. Rate and Undo use the same owner lock. A replayed import returns its existing receipt.

## Effects of a committed change

- A new usable word enters the next selection through Vocabulary. Summary and preview read committed data on each request and Start recomputes eligibility. Import creates Learning entries. Optional reading can be absent. A missing or blank meaning excludes both directions.
- Status, reading, notes, Topics and references leave the fixed session intact. A spelling or meaning change excludes remaining attempts in both directions. Deleting an entry also removes its live memory. Historical UUIDs and snapshots survive.
- One batch updates all affected slots before choosing a replacement prompt. An unaffected current attempt keeps its identity and phase. A paused session stays paused while work remains. The transaction closes Undo if its target changed. A session change consumes one version.
- The original size and prior effective ratings remain fixed. Excluded initial cards prevent second retries. An impossible initial completion ends early when the remaining eligible work runs out. Retry spacing counts effective reviews, so an undone attempt subsequently excluded by an edit contributes no spacing.

## Verification

The [PostgreSQL tests](../../../backend/internal/httpapi/practice_vocabulary_integration_test.go) cover AT-16 and AT-24. The real confirmation endpoint imported seven usable words without readings and one word without a meaning. Mixed Custom found 14 directions, Daily admitted up to ten and all four learning tables stayed empty. A bulk status change made one word Acquired. Custom introduced one direction and the scheduled direction became due at its saved due instant.

An actual matching failure and retry, a new import and a metadata update left the session and memory intact. A forced receipt failure rolled back the creation, meaning clear and queue changes. The successful retry excluded one initial card and one retry, retained the original assessment and memory, and ended early. Restoring the meaning restored eligibility. Deletion removed memory and recreation received a fresh UUID with no inherited failures.

Additional tests race edits against Rate and Undo, edit a paused revealed prompt, delete a batch and verify spacing after Undo. The [database harness](../../../scripts/test-db.sh) runs these checks with the existing Vocabulary and Import regressions. See the [combined verification results](M16-practice-results.md#verification). Independent M15 review and human data-integrity sign-off remain pending.
