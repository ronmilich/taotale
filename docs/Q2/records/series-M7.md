# Library Item Series M7 — Items & Series import

16 December 2026 · [Work plan](../plans/16-taotale-library-item-series-work-plan.md) · [Specification](../specifications/15-taotale-library-item-series.md)

## Using the Import Center

Open **Import → Items & Series**, choose a UTF-8 JSON file or paste the document, then select **Import**. The [Import Center](../../../frontend/src/routes/import.tsx) shares the file reader, byte counter and JSON editor with Vocabulary. Vocabulary remains the default category and retains its review and confirmation flow.

Both root arrays are required. Each standalone item and Series needs a language. A chapter inherits its parent language and can also declare the same language explicitly. Use an empty array for a Series without chapters. To add content to an existing Series, import standalone items and then use **Add existing items** in Series details.

```json
{
  "items": [
    {
      "title": "Morning",
      "languageCode": "ko-KR",
      "text": "  좋은 아침이에요.\r\n",
      "difficulty": "beginner",
      "notes": null,
      "isFavorite": true,
      "topics": ["Daily Life"]
    }
  ],
  "series": [
    {
      "title": "Tea",
      "languageCode": "zh-CN",
      "description": "Two short readings",
      "topics": ["Tea tasting"],
      "items": [
        { "title": "Green tea", "text": "绿茶很香。", "topics": ["tea TASTING"] },
        { "title": "Black tea", "text": "我喜欢喝红茶。" }
      ]
    },
    { "title": "Future lessons", "languageCode": "ko-KR", "items": [] }
  ]
}
```

With the default Topics and no existing Tea tasting Topic, the confirmed result is

```json
{
  "standaloneItemsCreated": 1,
  "seriesCreated": 2,
  "chaptersCreated": 2,
  "topicsCreated": 1
}
```

The Series and its first chapter share a Topic. The second chapter has none. Importing this document again with a new key creates independent content and returns zero new Topics. Two empty root arrays give zero counts and no writes.

## Implementation

- [POST /api/v1/import/library](../../../backend/api/openapi.yaml) requires one UUID Idempotency-Key. The [decoder](../../../backend/internal/httpapi/library_import.go) validates a maximum of 1,000,000 encoded bytes, exact field names, JSON types and Unicode before saving. It measures text in UTF-16 units and metadata in code points. Field errors include paths such as `series[0].items[1].difficulty`. Source whitespace and line endings survive decoding.
- [One transaction](../../../backend/internal/contentimport/import.go) locks the local owner, checks the receipt and enabled languages, resolves folded Topic names and creates missing custom Topics with the ordinary iris palette. The [shared inserts](../../../backend/internal/persistence/library_insert.go) use bounded groups of 512 statements. The server assigns each new parent ID and initial chapter positions in document order. The initial Series version stays at one. No audio generation, publication, reading status or vocabulary write occurs.
- [Migration 0016](../../../backend/db/migrations/0016_library_import_receipts.sql) adds a counts-only result to the existing receipt table. The hash covers the exact submitted bytes. The owner lock serializes concurrent retries and Topic creation with other writers. Identical requests return the original counts for 24 hours. Changed requests conflict and expired keys remain reserved.
- The [Import form](../../../frontend/src/features/import/LibraryContentImport.tsx) keeps the original request in memory while the outcome is uncertain. Recovery requires explicit action and uses the same bytes and key. After expiry the learner must check the Library and explicitly return to editing before attempting another import. Leaving the page discards local recovery state after a warning. Confirmed success refreshes the Topic catalog. The Library loads fresh results on entry.

## Verification

| Scope | Evidence |
|---|---|
| AC-17–18 | [Validation tests](../../../backend/internal/httpapi/library_import_validation_test.go) cover invalid JSON, Unicode, duplicate keys, types, languages, lengths and both known and streamed body limits. [Browser tests](../../../frontend/e2e/import-library.spec.ts) cover upload, pasted JSON, error focus, chapter order and adding standalone drafts to an existing Series in selection order. |
| AC-19–20 | [PostgreSQL tests](../../../backend/internal/httpapi/library_import_test.go) cover Topic reuse and concurrency, duplicate titles, exact text, empty Series, disabled languages and rollback on a chapter or final receipt failure. A 1,000,000-byte document crosses the insert group boundary and starts the next parent at chapter one. |
| AC-21–22 | Six concurrent submissions with the same key, original result replay, changed payload, expired key, intentional reimport, lost browser response, draft defaults and unchanged audio generation and vocabulary counts. [Component tests](../../../frontend/src/features/import/LibraryContentImport.test.tsx) cover inconsistent counts and local expiry. |

Checks on `codex/library-series-m0-m1` used disposable PostgreSQL 17.11 databases and mock speech.

- `go test ./...`, `go vet ./...`, `sqlc vet` and `sqlc diff` passed. `bash scripts/test-db.sh` passed 50 top-level tests and the restore comparison. The optional Practice scale benchmark was skipped. Focused `go test -race -count=1 ./internal/httpapi -run '^TestLibraryImport'` passed with PostgreSQL in the Go 1.27.4 Linux container. Local Windows Go lacked cgo.
- A 38,000-chapter stress case padded to 1,000,000 bytes initially exceeded the 10-second request deadline. Pipelining writes and setting membership during insertion brought the measured request to 6.3 seconds on the disposable Compose instance. The saved positions were 1–38,000 and every chapter remained a draft. This measurement depends on machine load.
- `pnpm typecheck`, `pnpm lint`, `pnpm check:ui`, `pnpm format:check`, `pnpm api:check`, `pnpm test --run --maxWorkers=1` (30 tests in 12 files) and `pnpm build` passed.
- `pnpm test:e2e` passed 62 desktop and emulated tablet cases across both import categories, Series, Library Series, Editor and publication. The sample above produced the documented counts on first submission and recovery, then zero new Topics with a different key.
- Chromium visual checks covered light desktop and dark tablet layouts with reduced motion. Neither layout showed horizontal overflow at 100% or 200% CSS zoom. These checks used emulation and did not include a physical tablet or screen reader.
