# Library Item Series M2 — lifecycle and transactional membership

15 December 2026 · [Work plan](../plans/16-taotale-library-item-series-work-plan.md) · [Specification](../specifications/15-taotale-library-item-series.md)

## Behavior

The [API](../../../backend/api/openapi.yaml) activates nine Series operations. The language is fixed at creation. Favorite updates leave the version and modification time unchanged. Metadata edits require a version and preserve omitted fields. Series details derive reading progress from published chapters and include drafts in chapter positions and assigned difficulty ranges.

The [membership service](../../../backend/internal/persistence/series_membership.go) locks both parents in UUID order before locking items in UUID order. It checks the requested versions and current membership under those locks. Append uses selection order. Reorder requires a complete permutation. Moves append at the destination and close the source gap. A real membership change advances each affected parent once. Repeating the same order or moving to the current parent leaves the version and timestamp unchanged.

Draft creation and direct publication append in the same transaction as item creation. A missing destination fails the save. Publication receipts distinguish destinations and preserve the hash for older standalone requests. Deleting a chapter requires both `expectedSeriesId` and `expectedSeriesVersion`. Deleting a Series requires `expectedVersion` and preserves every member as a standalone item. Unreferenced covers are released after commit.

Append and reorder stream UUIDs with a byte limit of `max(102400, 128 + 40 × N)`. Larger and chunked requests use a preflight count of eligible standalone items or current chapters. The transaction still checks the submitted IDs. Other request limits are unchanged.

## Verification

| Scope | Evidence |
|---|---|
| AC-01, AC-03–06, AC-23–24 | [Lifecycle tests](../../../backend/internal/httpapi/series_integration_test.go) validate responses against OpenAPI and check literal search, independent metadata, Topic deletion, shared cover lifetime, selection order, invalid batches, stale versions, gap closure, vocabulary links and unchanged item fields. |
| AC-02, AC-05–06 | [Direct publication](../../../backend/internal/httpapi/previews_integration_test.go) and [working revisions](../../../backend/internal/httpapi/revisions_integration_test.go) exercise replay, pinned audio, membership preservation and deletion. |
| AC-24–25 | [PostgreSQL tests](../../../backend/internal/httpapi/series_race_test.go) inject failures after intermediate writes, race opposite moves, append, reorder and deletion, and block draft creation on a disappearing parent. A 2,700-item append and chunked reverse reorder exceed the ordinary JSON limit. |

The Series integration tests passed five consecutive runs on disposable PostgreSQL 18.4. On PostgreSQL 17.11 the [Docker suite](../../../scripts/test-db.sh) passed 48 top-level tests and the database restore comparison. It skipped the opt-in million-event Practice benchmark. A separate Linux run of the Series tests passed under the Go race detector. Go tests and vet, sqlc vet and diff, OpenAPI lint, generated TypeScript freshness and frontend typechecking passed.

The scope is backend M2. Reading-status writes, unified browsing, management UI and import follow in later milestones. Duration checks use the existing active asset path and file size. M4 tracks propagation of checksum and decode failures from media integrity checks.
