# Q1 bugs and issues record

## 29 November 2026

| Report | Resolution |
| --- | --- |
| Bugs 1 · Reader vocabulary hover | Hovering over a highlighted vocabulary match opens a popup with the saved word and any reading or meaning. The popup sits outside the transcript, so playback timing and text selection keep the original offsets. Escape dismisses it. The existing Article vocabulary panel remains available on touch and keyboard. |
| Issues 1 · Library header | Removed the Library hero and its styles. Moved New article to the top navigation on the Library page. |
| Issues 2 · Cover uploads | Raised the encoded size cap to 5 MiB (5,242,880 bytes). The client, backend and OpenAPI agree. The 4096 × 4096 dimension limit and JPEG, PNG and WebP validation still apply. |
| Issues 3 · Library filters | Shortened Search titles and placed a Topics dropdown beside it. Library and Vocabulary share the same multi-select component, with native dismissal and selected counts. |
| Issues 4 · Language selector | The header shows locale codes and a local flag for the selected country. The compact native select keeps an accessible name. |
| Issues 5 · Vocabulary reading | The Mandarin forms and table say Pinyin. Other languages say Reading. Migration 0011 removes `reading_system` from PostgreSQL and retains all existing pronunciation text in `reading`. The API and legacy importer use the single field. |
| Issues 6 · Action icons | Library cards use Lucide icons for Favorites, opening, editing, downloading and deleting. The controls retain accessible names, disabled states and deletion confirmation. |

The flag images are local assets. [Flag image source](https://flagcdn.com/) · [Lucide Solid package](https://lucide.dev/packages)

### Upgrade

TaoTale applies migration 0011 on startup. Revision 10 backup bundles are tied to the revision 10 build by the existing restore checks. Restore those bundles with the original build before starting them with revision 11.

### Verification

- All 72 desktop and tablet Playwright cases passed. The eight vocabulary cases passed again after the table and search labels were updated. All 10 frontend unit tests passed, and TypeScript, lint, generated query, OpenAPI and production audit checks passed.
- Restored a copy of the merged revision 10 backup and upgraded it to revision 11. The digest of the vocabulary rows matched after excluding only the removed column. Checked the popup on the exact reported article and verified playback, 260 timed phrases and two covers across the three restored articles.
- The 12 disposable PostgreSQL integration tests passed, including both sides of the new upload limit and preservation of an existing cover. The synthetic legacy import passed and preserved the pronunciation and article reference. The revision 11 bilingual backup rehearsal restored the data and rejected an altered checksum list.
- The F7 quality run met its performance and bundle budgets and produced 33 screenshots. Checked the revised Library header, filters and icons in desktop light and tablet dark. [Quality workload and limits](../records/tao-47-48-quality-baseline.md)

## 30 November 2026

Removed Manage topics from the Library. The Topics dropdown filters cards, and the article editor provides topic creation and assignment.

Verified 20 desktop and tablet browser cases across the Library, media and navigation suites. The desktop cover case passed on retry after a Chromium launch timeout.
