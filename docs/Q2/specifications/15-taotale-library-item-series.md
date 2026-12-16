# 15 — TaoTale: Library Item Series

**Roadmap:** Q2 · Feature 03\
**Status:** Approved product and architecture specification — discovery complete (21/21, 100%)\
**Decision baseline:** 15 December 2026\
**Companion:** [16 — Library Item Series implementation work plan](../plans/16-taotale-library-item-series-work-plan.md)

This document consolidates the approved LIS-01–21 decisions, supporting defaults and acceptance contract. It supersedes `15-taotale-library-item-series-v4.md` for this feature. It is an implementation specification, not evidence of implemented functionality or passing tests. The original v4 attachment and baseline project specifications remain unchanged. Existing TaoTale requirements apply unless explicitly amended here. Code, physical migration SQL and machine-readable OpenAPI must be authored and verified in implementation.

## 0. Authority, scope and change control

- Latest owner decisions in this specification govern Q2 Feature 03. The existing specifications 01–14 govern the rest of the application. In particular, 01/02 govern product scope and existing decisions; 03/04/05 govern SolidJS, Go/Gin and PostgreSQL/sqlc; 06 governs source/audio identity; 08/09 govern UI and interaction; 10 governs REST/OpenAPI; 11/12 govern operations and verification. 07 is deferred AI context; 13/14 provide roadmap and provenance.
- Baseline: one local persistent owner, loopback-only deployment, supported learning-language catalog (initially `zh-CN`, `ko-KR`), globally shared Topics, exact source preservation, existing Editor/draft/publish/revision lifecycle, immutable verified audio, ordinary Reader and vocabulary references. Existing provider adapters, settings and media policies remain authoritative. No new provider or paid workflow is introduced by Series.
- The existing Import page and Vocabulary import are owner-confirmed current functionality; their actual implementation and repository layout must be inspected before reuse. The earlier target MVP documents do not enumerate that page. The latest decision explicitly extends it.
- New feature scope: ordered Series; independent metadata and membership; unified Library discovery; Series details and management; contextual Reader navigation; ordinary item reading status and derived Series progress; unified JSON import; acceptance coverage. Export is excluded.
- All 21 discovery areas are resolved. Implementation-specific names, generated types and query layouts may be adapted to the actual codebase without changing approved behavior. Any material deviation requires a recorded decision; do not silently reopen a locked product rule.

### Explicit amendments to earlier decisions

| Area | Final ruling |
|---|---|
| LIS-07.5 | Library Series cards expose direct Start/Continue/Read again, as well as Open Series (LIS-08). |
| LIS-05.5 | Direct import into an existing Series is excluded (LIS-18). Import standalone items, then append using existing multi-select association. New Series imports retain JSON order. |
| LIS-13 | Persist `in_progress` when actual audio playback starts advancing, not on Reader exit (LIS-20). No status write merely on opening or restoring resume. |
| LIS-12/13 | Preserve reading status on publication of any source revision, including materially changed text (LIS-20). Manual reset remains available. |
| LIS-07/12 | Every item and Series card on the Library page must visibly display its applicable status; show an explicit availability label when reading status is not applicable (owner's final LIS-21 refinement). |
| LIS-19 | No new content export or portable package functionality. Existing audio download and database/media backup are unaffected. |

## 1. LIS-01 — Motivation and product definition

**LOCKED.** A Library Item Series is an intentionally ordered group of thematically related ordinary Library items in one learning language. A Series should feel like opening a book, not managing a project. It supports contextual continuity, repeated exposure to vocabulary/grammar, sequential reading and listening, fast navigation, progress awareness and low-friction content preparation.

Example: *The History of China* (`zh-CN`): Origins of Chinese Civilization → Xia and Shang → Zhou → Qin → Han → Three Kingdoms. An external author (e.g. ChatGPT) can incorporate 朝代, 王朝, 赋税, 统治, 政权, 统一 and constructions such as 不仅……而且…… and 由于……因此……. Those constraints belong in the resulting texts, not persisted learning-context data. Other uses include fictional stories, books, tea culture, science, economics and increasing difficulty.

Intended journey: author related texts externally → import JSON → edit drafts and explicitly generate verified audio → publish individual items → read/listen in the existing Reader → collect vocabulary and continue through the sequence. Order guides, not restricts, access. No prerequisites.

Reading status is a general Library item capability, including standalone items. Efficient import supports standalone content and complete Series. Basic statistics are included. Continuous playback, native Series AI generation and export are excluded or deferred as specified below.

## 2. LIS-02 — Domain model and Series types

**LOCKED — Option A: Sequential Series.** Reject stored contextual learning constraints (B) and structured courses (C).

Introduce `LibrarySeries` as one first-class domain entity. It owns identity, one learning language, existing local owner, metadata and membership/order. Each member is an ordinary `LibraryItem` with independent identity, source text, audio, vocabulary, Topics, difficulty, Favorite and reading status. A chapter is a role/position, not a separate entity or type. Derive aggregate status and progress from members.

No Series-type enumeration, nested Series, modules, curriculum hierarchy, prerequisites, learning-context entity, subject-context field, target words, grammar entities, AI prompts or generation instructions. Topics are classification; Series are ordered reading sequences. Do not replace Topics.

## 3. LIS-03 — Membership and relationships

**LOCKED — Option A: Exclusive membership.**

```text
LibrarySeries  0..1 <--------------------> 0..N LibraryItem
              parent                        members
```

An item is standalone or belongs to exactly one Series. A Series can contain zero or more items, including drafts. A member cannot occur twice or be shared between Series. Same owner and language are mandatory.

| Operation | Behavior |
|---|---|
| Add existing standalone item | Associate existing identity; append. |
| Create within Series | Save ordinary item and associate atomically; no placeholder on open/preview. |
| Remove member | Detach; item becomes standalone; close position gap. |
| Move member | Transfer existing identity; close source gap and append destination. |
| Delete Series | Detach all members, preserve all ordinary items. |
| Delete ordinary member item | Delete through ordinary lifecycle; close gap, preserve vocabulary entries, release only unused assets. |
| Duplicate or cross-owner/language association | Reject; do not silently move or copy. |

Remove/move/detach preserve UUID, title, exact source, audio and timing, own cover, metadata, vocabulary references, difficulty, Favorite, reading status and existing item+asset resume. Membership/order changes do not invalidate audio or create new content versions. No many-to-many join table or duplicate arrays. Store nullable `series_id` and `series_position` on items (§20).

## 4. LIS-04 — Series metadata and derived properties

**LOCKED:** LIS-04.1 B independent Topics; .2 C derived difficulty range; .3 A independent Favorites; .4 A optional dedicated cover; .5 A derived reading status/progress.

### 4.1 Persisted entity

| Property | Meaning |
|---|---|
| `id` | Backend-assigned UUID. |
| `userId` | Backend-resolved local owner; never trust supplied owner ID. |
| `languageCode` | Exactly one enabled language; immutable after creation, even empty. |
| `title` | Required nonblank Series name; duplicate titles allowed. |
| `description` | Optional subject overview. |
| `coverImageId` | Optional existing media reference. |
| `isFavorite` | Independent Boolean, false default. |
| `version` | Optimistic version for metadata, membership and order. |
| `createdAt`, `updatedAt` | Creation and modification timestamps. |
| Topics | Independent joins to existing global Topic catalog. |
| Membership/order | Stored on member items, not a duplicate list of IDs. |

```typescript
type LibrarySeries = {
  id: string;
  userId: string;
  languageCode: string;
  title: string;
  description: string | null;
  coverImageId: string | null;
  isFavorite: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
};
```

No Series text, voice/rate, audio asset, segmentation, generation job, publication lifecycle or independently persisted difficulty/status/statistics.

### 4.2 Topics, Favorites and cover

- Reuse owner-global Topics; maximum 10 per Series. No inheritance, propagation or automatic synchronization between Series and member Topics. Topic deletion removes joins, never entities; protect default Topics. Moving an item does not change its Topics.
- Series and item Favorites independent, default false, explicit idempotent set-value. No cascade. Favorite does not advance entity version, modification timestamp or Newest order. Focused writes protect against stale broad updates.
- Optional dedicated Series cover; stable Series-specific placeholder if absent, removed or unreadable. Do not use first chapter or collage. Reuse staged upload and safe reference cleanup; JPEG/PNG/WebP, actual format and dimensions ≤4096×4096, inclusive 1,000,000 encoded bytes for new/replacement media. Existing oversize legacy assets remain readable under baseline policy. Member covers independent.

### 4.3 Difficulty

Use manually assigned ordered levels `beginner`, `intermediate`, `advanced`; null = Unspecified. Compute min/max of all classified members, including drafts. Ignore unclassified members; no inference.

| Classified levels | Display |
|---|---|
| Beginner only | Beginner |
| Intermediate only | Intermediate |
| Advanced only | Advanced |
| Beginner + Intermediate | Beginner–Intermediate |
| Intermediate + Advanced | Intermediate–Advanced |
| Beginner + Advanced (with or without Intermediate) | Beginner–Advanced |
| None | Unspecified |

Recalculate on membership or difficulty changes. Filtering uses actual member levels, not range overlap (§7).

### 4.4 Reading progress and projections

Published items contribute regardless of current audio health. Drafts do not. Empty/draft-only Series have no reading status or percentage; all published completed with drafts remaining is Completed for available content, with explicit draft indication.

| Projection | Derivation |
|---|---|
| `itemCount` | All members. |
| `publishedItemCount`, `draftItemCount` | Publication lifecycle counts. |
| `completedItemCount`, `inProgressItemCount`, `newItemCount` | Published members only. |
| `completionPercentage` | 100 × completed published / published count; null if zero published. |
| `totalDurationMs` | Sum known validated published audio durations; indicate incomplete data if needed. |
| `difficultyRange` | Min/max classified members or null. |
| `readingStatus` | Derived as in §13; null when no published content. |

No stored counters, derived status columns, duration weighting or cached next-unfinished pointer. Counts, percentages, duration and difficulty respond to current data. Do not infer publication from file availability.

## 5. LIS-05 — Ordering and numbering

**LOCKED:** .1 A explicit manual order; .2 A derived numbers; .3 drag-and-drop without separate up/down controls; .4 B immediate persistence; .5 A append.

Persist contiguous positive one-based positions 1…N; chapter number is the position, never a second column or title prefix. Drafts occupy positions and retain them on publication. Title/difficulty/reading status/audio changes never reorder. Filtering never changes canonical positions. New items and selected existing items append (multi-select order); moving appends to destination and closes source gap; deleting/detaching closes gap. Insert between chapters by append then reorder. New Series import preserves JSON array order. Direct append import is excluded; standalone import then association is supported.

### Interaction

Drag handle in management mode only; mouse/tablet touch drag, surrounding rows respond, clear drop indicator. Invalid drop or cancel restores confirmed order; unchanged drop no write. No separate reorder mode, visible move-up/down buttons, Save Order or Cancel Order buttons. The same handle must support keyboard and non-drag single-pointer pick-and-place, with accessible labels, position announcements, focus retention and cancel. This is a mandatory accessibility requirement; library implementation/dependency selection is verified during implementation.

### Persistence

1. Preview order locally during gesture, no writes.
2. On changed valid drop/place, optimistic visual reorder and one request containing complete ordered UUID list and expected Series version.
3. Block conflicting pending membership/reorder actions within the Series. Backend protects concurrent tabs.
4. Atomically validate exact membership set and assign positions/version; normal confirmed success is silent.
5. Confirmed failure: rollback visible order, offer retry. Unknown outcome: fetch authoritative order/version before deciding. Stale version: refresh, notify, allow explicit reapply; no silent merge.

```json
{"expectedVersion":4,"orderedItemIds":["item-id-1","item-id-3","item-id-2","item-id-4"]}
```

IDs in illustrative snippets are placeholders; actual IDs are UUIDs. Reject duplicate, missing, unknown or foreign members. Reorder is not a membership operation. A changed completed gesture is itself explicit mutation, not general autosave. Use contiguous integers, no sparse ranks/fractional indexing/linked lists. See §20 for locks and deferred uniqueness.

## 6. LIS-06 — Shared learning context

**RESOLVED by LIS-02.** External authoring owns vocabulary, grammar and prompt instructions. Title/description/text represent subject context, array order represents chapter plan. Existing Reader collects ordinary language-scoped vocabulary. No persisted Series learning context or duplicated linguistic metadata; intended exposure is not mastery.

## 7. LIS-07 — Unified Library integration and discoverability

**LOCKED:** .1 C unified hierarchical Library; .2 C contextual chapter visibility; .3 B independent title search; .4 independent Topics/Favorites, actual member difficulty, derived availability, AND across filter groups; .5 B specialized cards/shared anatomy with direct reading shortcut (amended by LIS-08); .6 B unified sort/paging; .7 B unified Create control.

### 7.1 Hierarchy and visibility

One language-scoped `/library`, not separate competing main navigation modules. Series appear as book-like entries and chapters are normally nested within them without changing their identities.

| Content selector | Eligible results |
|---|---|
| All, no substantive filters | Series and standalone items. |
| All with nonempty title search or substantive filter | Independently matching Series, standalone items and member items. |
| Series | Matching Series only, including empty where permitted. |
| Items | Matching ordinary items including members. |

Substantive filters: Topics, difficulty (including explicit Unspecified), publication availability, Favorites only, nondefault reading status. Sorting, pagination, defaults or active language selection alone do not reveal chapters. Member cards outside Series identify parent and true position, link parent, open ordinary Reader/Editor. No duplicate result in one list; no unsaved previews or working revisions as separate entries.

### 7.2 Filters

Literal case-insensitive title substring, SQL wildcard escaping, existing search length (120 code points); no text/description/parent-title expansion. Each entity matches its own title; both may match independently. Retain Untitled draft fallback.

| Filter | Item | Series |
|---|---|---|
| Topics | Own | Own only |
| Classified difficulty | Exact level | At least one member actually assigned that level, drafts included |
| Unspecified difficulty | Null | No classified members (including empty) |
| Favorites only | Own flag | Own flag |
| Has published content | Published | ≥1 published member |
| Has drafts | Draft | ≥1 draft member |
| All content | All saved | Any Series |
| Reading status | Own published status | Derived status from published members |

OR within selected Topics; AND across groups; mandatory owner/language scope. Absence of difficulty filter is distinct from explicit Unspecified. A Series with Beginner and Advanced, no Intermediate, does not match Intermediate. A Series with Beginner and unclassified members does not match Unspecified. Mixed Series match both publication availability choices; empty matches neither. Drafts and no-published Series do not match specific reading status. Series predicates are independent aggregate predicates: Advanced draft + Beginner published may match Advanced AND Has published; use Items for conjunction on same member. Favorite member does not imply favorite parent, and vice versa.

### 7.3 Cards — mandatory visible status on every card

Use common visual anatomy, specialized `LibraryItemCard` and `LibrarySeriesCard`, no all-purpose polymorphic card. Card navigation, Favorite, status controls and parent links are distinct accessible targets; no nested interactive elements or hover-only actions.

| Information | Item card | Series card |
|---|---|---|
| Identity | Own cover/fallback, title, description, parent/chapter when applicable | Series label, dedicated cover/placeholder, title, description |
| Metadata | Own Topics (up to two +N), difficulty, Favorite | Own Topics, derived difficulty, Favorite |
| **Status (always visible)** | Draft for unpublished; published reading status (Not started / In progress / Completed) | Empty if zero members; Draft only / No published chapters if no published content; otherwise derived reading status and draft indication where relevant |
| Learning info | Verified published audio duration if available | Chapter count, exact completed/published counts, progress where applicable, drafts remaining |
| Primary action | Open Reader or Continue editing | Start reading / Continue reading / Read again when eligible |
| Secondary action | Existing menu, parent link for chapter | Open Series always available; management via details |

The status requirement applies in every content selector, filter state and responsive card layout, including standalone/member items, empty and draft-only Series, and published items with missing media. Status must be readable without opening a card, hovering or relying solely on color. Draft/Empty/Draft only are availability labels, not new reading-status enum values. Published item cards expose the ordinary manual status control. Series status is read-only derived; no independent setter. If all published chapters completed but drafts remain, show Completed plus drafts remaining. The exact phrase for draft-only Series may follow existing UI language conventions; use a single consistent label.

Series cards have no nested chapter grid, reorder handles, oversized stats panel or competing audio player. Direct reading shortcut uses shared §13 continuation policy and canonical item routes. Resolve stale targets safely; do not autoplay. No published content means actionable guidance, not misleading 0% or disabled unexplained play. Card and details use the same projections.

### 7.4 Sorting, pagination and creation

Sort combined eligible entries before server pagination: Newest (creation time descending), Oldest, Title A–Z/Z–A using existing collation; stable kind + UUID tie-breakers. Eight entries/page default, existing bounded paging. Total counts visible eligible entries, not hidden children. Reset page on filter change, clamp exhausted page after mutations. No Series sort time derived from last member edit. Favorite/status changes do not alter Newest. Canonical chapter order independent of Library sorting.

Unified Create control (accessible split button if supported) keeps fast New Item shortcut and New Series. Existing Import page extended per §17. Maintain URL filters, history, debounce, loading/refresh/error/empty/focus behavior. Revalidate affected projections on confirmed mutations. Backend unified `GET /library`, `GET /items` remains item-specific. Use server `UNION ALL`, not client merge (§20).

## 8. LIS-08 — Series details page

**LOCKED:** .1 B compact overview; .2 B compact chapter rows; .3 B contextual Start/Continue; .4 B explicit management (LIS-09 in-page mode); .5 B all chapters including drafts; .6 A no chapter filters; .7 B dedicated Series details, canonical item routes.

- `/series/:seriesId` displays cover, title, optional description, language, own Topics, derived difficulty, chapter count, Favorite, progress and primary contextual learning action before ordered contents. Compact, not promotional hero. Display status using same derivation as card.
- Rows: true chapter number, title or Untitled draft, assigned difficulty if present, verified published duration, reading status or Draft, accessible independent Favorite. No repeated parent title, cover, description or Topics. Suggested target may be distinguished without relying on color or restricting access.
- All members in canonical order, including drafts. Draft opens ordinary Editor; published opens Reader (even if audio missing, use text fallback). Drafts have no reading progress or published duration from previews. Empty/draft-only guidance offers preparation actions. Every published chapter directly selectable, even after draft. No chapter search/filter/sort/grid view in initial feature, no arbitrary product-level chapter cap.
- Start/Continue/Read again target policy §13; no separate Play Series or auto-play. Canonical Reader `/items/:itemId`, saved draft `/create?draftId=...`, published edit `/items/:itemId/edit`. No nested Series Reader route. Series details uses stored language regardless of current global selector; preserve Library filter/page return context where applicable, ordinary Back/Forward and not-found recovery.
- Management entered explicitly in same details page (§9). No permanent admin controls in learning overview. Use lightweight summary/read projection; do not fetch every chapter source/audio/timings/vocabulary/revisions or issue per-row requests. Server-consistent aggregates and order. No new persistent UI state or global Series session.
- Existing skeleton, refresh, retry, empty, cover fallback, Favorite pending/failure, keyboard/tablet/focus conventions apply. Stale suggested target revalidated through ordinary authoritative item load.

## 9. LIS-09 — Creation and management

**LOCKED:** .1 A metadata-first; .2 C management mode in details; .3 A existing Editor with Series context; .4 B searchable multi-selection; .5 B bidirectional membership entry points; .6 B shared small create/edit metadata dialog; .7 B focused confirmed remove/move; .8 A always preserve members on Series deletion; .9 B selective bulk.

### 9.1 Shared metadata dialog

Create empty Series from Library Create. Required title and explicit language, default active language; editable on creation, read-only afterward. Optional description, Topics and cover. Favorite defaults false and is a separate mutation, not form edit. No difficulty, progress, counts or order fields. No wizard or unsaved combined chapter editor. Submit Create Series → persist → navigate to details with Create new chapter / Add existing items guidance. Edit opens **same small dialog**, prefilled, with Save changes. Reuse existing Topic selector, staged cover uploader, validation and UI-library dialog. Cancel creates nothing; preserve dirty values, focus and failed input, versioned edit, no autosave. Upload alone does not persist entity. No member metadata changes.

```typescript
type SeriesMetadataDialogProps =
  | { mode: "create"; languageCode: LanguageCode }
  | { mode: "edit"; series: LibrarySeriesSummary };
```

### 9.2 Management mode

Within same details route, local SolidJS presentation state, default learning view. Management reveals Edit details, Add chapters, per-item edit/remove/move/delete, reorder handles and Delete Series. Done managing exits presentation mode, not Save. No `/manage` route, global dirty management form or special reorder mode. Existing unsaved Editor/Notes/dialog guards take precedence. Return from Editor follows existing route context; no persisted mode. No direct import from management.

### 9.3 Create chapter

Add chapters → Create new chapter opens ordinary Editor with `/create?seriesId=...`, shows explicit parent and intended append; fixed Series language, existing voice preferences. No inherited Topics, cover, Favorite or difficulty. No position reservation or placeholder. Unsaved preview stays temporary. Save Draft or direct Publish creates ordinary item and assigns membership/actual next position in one transaction; direct publication retains READY/idempotency validation. Failure cannot silently produce standalone item. If Series gone or incompatible, preserve input and offer explicit standalone save or select another eligible Series. Subsequent saves/publication preserve membership and identity.

### 9.4 Add existing items

Searchable multi-select dialog of saved same-owner/language standalone items (draft/published). Exclude members of any Series. Literal title search, preserve selections across pages/search, show count and selection order, allow deselection. Predicted positions are estimates until server commit. Append in confirmed selection order. Atomic all-or-nothing; if any invalid/ineligible, reject, refresh, revise selection. No copying, auto association by Topics or status reset.

### 9.5 Membership entry points

From Series management and saved item menus/Editor context (not permanent metadata field, not Reader admin): standalone → Add to Series (select eligible and confirm); member → Remove from Series (lightweight confirmation explains item survives); member → Move to Series (destination selector is confirmation, exclude source); member → Delete item (ordinary destructive confirmation states membership removal and vocabulary preservation). If no destinations, explain; no automatic creation/detach. A move is distinct from add; moving to same Series is no-op if requested. No global Undo or batch Save workflow.

### 9.6 Delete Series

Confirmation names Series and member count, explains all become standalone, Series metadata/Topic associations/order removed; member text/audio, covers, own metadata, vocabulary, status, resume preserved. Revalidate expected version and membership; if changed refresh and reconfirm current consequences. Atomically detach all then delete Series and its joins. Never cascade member deletion, delete shared Topics or member assets. Release Series cover only when unreferenced after commit. Return to applicable Library on confirmed success; failure preserves all.

### 9.7 Selective bulk and writes

Only multi-item association and full-sequence reorder. Defer bulk remove/move/delete, bulk difficulty/Topic/Favorite assignments, generic admin toolbars. Import is independently scoped. Reuse focused operations and existing media/validation/error/navigation/backup conventions. Revalidate affected Library, Series details, candidate lists, positions and continuation targets. No member content changes from organization mutations. See §20 for SQL/transactions.

## 10. LIS-10 — Reader integration

**LOCKED:** .1 B unified contextual Reader; .2 B compact header; .3 D header Previous/Next + end-of-transcript Next; .4 B on-demand chapter picker; .5 A strict adjacency (no skipping drafts); .6 C explicit destinations + normal history; .7 A full Reader remount on item change; .8 A stable per-mount snapshot.

### 10.1 Header and navigation

Ordinary `/items/:itemId` resolves membership from authoritative item, not route origin or required Series parameter. Member header includes linked parent title, true chapter number and total (e.g. Chapter 4 of 6), picker, Previous/Next, existing title/actions. No repeated Series cover/Topics/Favorite/progress/admin panel. Standalone has no Series controls. Preserve ordinary Reader/Notes/vocabulary/audio.

Previous/Next are immediate canonical neighbors including draft positions. Disable first/last boundaries; at end of transcript display descriptive Next chapter action with destination title/position if eligible; last chapter offers Series overview, no wrap. Adjacent draft blocks that direction with explanation. Example published 1,2,4,5; draft 3 blocks Next from 2 and Previous from 4. Direct 4 remains available through picker, details or link. Published with broken audio remains Reader destination. No fixed extra navigation toolbar or player chapter controls.

Chapter number control opens compact scrollable accessible popover listing every member in order, true number/title/current marker, Draft label for drafts; current visible. Published entries selectable; draft entries cannot open Reader (Editor via details). Optional compact accessible reading-status indicator. No cover, administration, mandatory search or statistics. Selection uses UUID, not position. Picker open/close does not reset audio or create history entry.

Explicit Back to Library restores applicable context, otherwise correct language Library; parent link opens learning details. Browser history is not sequential chapter navigation; explicit changes push normal navigation. Direct links survive moves/detach; missing Series/item use existing not-found; draft route uses Continue editing recovery.

### 10.2 Lifecycle and snapshot

Full item-specific Reader remount whenever item UUID changes. Before navigation honor Notes Save/Discard/Stay and persist valid outgoing item+asset resume. Cancel leaves current Reader intact. Stop/dispose outgoing audio, listeners, requests, overlays and item state; incoming mount loads coherent source/asset/segments, vocabulary/Notes, restores only its resume, no autoplay. Retain client preferences. Prevent stale async responses or mismatched source/audio. No full remount for theme, Favorite, Notes, popup or unrelated metadata.

Keep original membership/title/order/count/adjacent IDs/picker snapshot for mounted Reader, including concurrent changes in another tab. No polling, focus-triggered Series refresh or pre-navigation targeted Series revalidation. Follow displayed UUID even if position changed, never substitute. New mount/reload obtains fresh context. Authoritative destination item read still enforces publication and missing/deleted handling; stale parent link has ordinary recovery. Snapshot does not bypass media integrity, language or dirty guards. Lightweight context embedded in existing item detail (§20); no other chapter source/audio payload or global navigation store.

## 11. LIS-11 — Continuous playback

**RESOLVED — EXCLUDED.** Each recording independent. Audio end updates status only; never navigates or starts another recording. Every Start/Continue/Read again, Next/Previous, picker or direct link opens without autoplay; user presses Play. No playlist, auto-next toggle, Series timeline/listening mode, preload infrastructure, playback-intent transfer or background continuous audio.

## 12. LIS-12 — Ordinary item reading status

**LOCKED:** .1 B three states; .2 C hybrid manual/automatic; .3 C compact icon/label; .4 B Reader, cards, details rows; .5 A single-select filter.

```typescript
type ReadingStatus = "new" | "in_progress" | "completed";
```

| Value | Label | Meaning |
|---|---|---|
| `new` | Not started | Newly published/unstarted (or manual reset). |
| `in_progress` | In progress | Learning begun but incomplete. |
| `completed` | Completed | User marked complete or audio ended. |
| null | Draft availability label | Not applicable to unpublished items. |

Publication and learning status are independent; not mastery or Vocabulary Learning/Acquired. PostgreSQL authoritative; resume remains client-local per item+immutable asset; completed may have nonzero resume. No inference from resume. No draft reading status. Every Library card has visible status (§7); compact consistent circle/clock/check-circle and neutral/amber/green semantic tokens, accessible label, never color alone. Picker may use compact accessible icon. Reusable `ReadingStatusControl` for published Reader, item cards and Series rows. Small menu, explicit reversible set-value; no dialog, Save, confirmation or bulk editing. Not editable in Editor or picker. Series status read-only.

Filter: All statuses default, Not started, In progress, Completed. Nondefault filter reveals independently matching member items in All. Drafts/no-published Series don't match specific status. Use URL state and normal filter conjunction. Focused status writes do not overwrite unrelated state or advance item content version, modification time or audio fingerprint. Revalidate affected projections after confirmation.

## 13. LIS-13 — Reading progress and continuation

**LOCKED, amended by LIS-20.** Owner approved persisting `in_progress` when actual playback starts advancing (not on exit) and preserving status through all source revisions.

| Event | Result |
|---|---|
| Initial publication | `new`. |
| Open/inspect Reader, restore resume, seek without playback | Unchanged. |
| Actual playback begins advancing | `new` → `in_progress` once; other states unchanged. |
| Pause/partial exit | Unchanged; earlier successful write already persisted. |
| Actual native audio end | `new` or `in_progress` → `completed`; completed is no-op. |
| Replay completed item | Never auto downgrade. |
| Manual choice | Any valid state, reversible; may complete silent reading. |
| Source revision publication, voice/rate change, regeneration, membership move/detach | Preserve status. |
| Auto event for obsolete audio asset | Ignore. |

No minimum listening threshold, scroll/reading-time rule, coverage test, session history, mastery or intra-item percentage. Do not pretend unload writes guaranteed; persist during active playback. Status controls work on published text fallback with unavailable audio. Manual choice suppresses subsequent automatic changes in same mounted Reader (session-local). Serialize pending automatic/manual writes so earlier delayed auto cannot override later confirmed manual selection in that Reader. Across tabs use conditional writes and active asset check; no global manual-override precedence guaranteed, no extra status-version column. See §20 for request semantics and §21 for failure tests.

### Derived status

Let P = published members, C = completed published, I = in-progress published, N = new published. P = C+I+N. No published → null/no progress. P>0 and C=P → completed. N=P → new. Otherwise in_progress. Missing audio still published and eligible. Completion percent = 100×C/P; exact counts always displayed, whole-percent rounding, cap displayed 100 at 99 when C<P. Drafts remaining distinguished. No separate Series status or counters.

### Shared continuation policy

| Derived state | Action and target |
|---|---|
| new | Start reading → first published member |
| in_progress | Continue reading → first unfinished published member (new or in_progress) |
| completed | Read again → first published member, no reset |
| null | No reading action; empty/draft-only guidance |

Use canonical order, never Library sort or filters. Shared card/details policy; may target published after a draft, unlike strict adjacent navigation. Ordinary Reader, no autoplay, independent resume, no last-read pointer or Series session. All published members directly accessible.

## 14. LIS-14 — Vocabulary and grammar integration

**RESOLVED — no additional integration or persistence.** Content embeds desired vocabulary/grammar. Existing language-scoped Reader selection, collection, matching where verified, source references and manual vocabulary status continue independently. No target-word/grammar lists, context entities, mastery tracking or new vocabulary workflows.

## 15. LIS-15 — Basic statistics

**LOCKED — A: Basic only.** Compact existing overview/card conventions, not a separate statistics page. Count all chapters; count published and drafts; completed published count, exact denominator and derived percent; sum validated published audio milliseconds before formatting. Missing/invalid audio must not fabricate duration or reclassify publication; indicate incomplete duration (when none available, avoid implying verified zero for nonempty published set). No percent if no published; no false 100% from rounding. Derived difficulty/status remain as above. No stored counters, word/character counts, average duration, study-time tracking, progress history, analytics/chart or duration weighting.

## 16. LIS-16 — Native AI integration

**RESOLVED — DEFERRED.** No native Series AI generation, wizard, prompt/context persistence or provider integration in current feature. External tools author JSON. Ordinary explicit synthesis/publishing unchanged; import never triggers paid calls. Future native AI requires separate discovery; no repeal of existing application AI/audio specifications.

## 17. LIS-17 — Library Item import

**LOCKED — unified Items & Series JSON import, with automatic creation of missing Topics (A).** See §18 for Series-specific semantics. Both decision areas share one format and one import operation.

### 17.1 Entry point and workflow

Extend the existing Import page with a second category, **Items & Series**, alongside Vocabulary. Reuse the actual Vocabulary import input method, controls, feedback and UI conventions (inspect implementation first); the design illustrated JSON file selection and a JSON format example. Do not require a separate paste/file workflow if the existing import already solves it. Support single and multiple items, empty and populated Series, or a mixed batch in one JSON document. No dedicated import route beyond the existing page, wizard, mandatory preview/confirmation screen, per-item selection or conflict resolution UI. Explicit Import is the committing action.

Validate entire document, then persist in one transaction. Pending disables duplicate submission; preserve original input on failure; show actionable field paths and concise confirmed counts on success (standalone items, Series, chapters, Topics created). Refresh affected Library/Topic queries after confirmed success. No background job or automatic paid synthesis. A successful import produces ordinary saved drafts and Series, not a new content type.

### 17.2 Canonical import document

Root object has **exactly two required properties**, `items` and `series`, both arrays. Each may be empty; if both are empty, report nothing to import and do not write. No version field or alternative envelope in this release. UTF-8 JSON, camelCase. Reject unknown properties, malformed JSON/UTF-8, invalid Unicode escapes and wrong types; do not coerce values. Preserve exact decoded source text, including whitespace, punctuation and line endings. Validate nonblank title/text without trimming source. The import-specific request cap is 1,000,000 encoded bytes inclusive (§20); normal item limits still apply.

```json
{
  "items": [
    {
      "languageCode": "zh-CN",
      "title": "中国茶文化",
      "description": "Introduction to Chinese tea culture.",
      "difficulty": "intermediate",
      "topics": ["Culture", "Tea"],
      "text": "中国人喝茶的历史很长。"
    }
  ],
  "series": [
    {
      "languageCode": "zh-CN",
      "title": "中国历史",
      "description": "An introduction to Chinese history.",
      "topics": ["History"],
      "items": [
        {
          "title": "夏朝",
          "difficulty": "beginner",
          "text": "夏朝是中国古代的一个王朝。"
        },
        {
          "title": "商朝",
          "difficulty": "intermediate",
          "text": "商朝是中国历史上的一个重要王朝。"
        }
      ]
    },
    {
      "languageCode": "zh-CN",
      "title": "中国经济",
      "items": []
    }
  ]
}
```

Example creates 1 standalone item, 2 Series, 2 member items, all 3 items as drafts. First two chapters of 中国历史 have positions 1 and 2. 中国经济 is empty. Topics independent; chapters do not inherit History.

### 17.3 Import fields and defaults

| Item field | Required | Validation/default |
|---|---|---|
| `title` | Yes | Nonblank, 1–120 Unicode code points (ordinary title validation). |
| `text` | Yes | Nonblank, exact source, existing item UTF-16 cap (baseline 1,500). |
| `languageCode` | Standalone yes; chapter optional | Supported enabled code; chapter inherits parent if omitted, if present must equal parent. |
| `description` | No | String or null; default null; ≤1,000 code points. |
| `difficulty` | No | `beginner`/`intermediate`/`advanced` or null; default null. |
| `topics` | No | Array of names; default []; max 10 distinct normalized names. |
| `notes` | No | String or null; default null; ≤5,000 code points. |
| `isFavorite` | No | Boolean; default false. |

| Series field | Required | Validation/default |
|---|---|---|
| `title` | Yes | Nonblank, 1–120 code points. |
| `languageCode` | Yes | Enabled supported code. |
| `items` | Yes | Array of chapter item objects; [] allowed. |
| `description` | No | String or null; default null; ≤1,000 code points. |
| `topics` | No | Array of names; default []; max 10 distinct normalized names. |
| `isFavorite` | No | Boolean; default false. |

Use ordinary metadata validation/normalization for metadata; never change exact source. Topic name limit baseline 1–40 code points; existing normalized key and default accessible color rules. Deduplicate repeated normalized names within each association and across the batch. Reuse existing Topics case-insensitively; never overwrite existing name/color/default identity. Automatically create missing Topics in the same transaction using ordinary custom Topic creation rules; concurrent creations resolve through existing unique name key and transactional get-or-create. No implicit inheritance between Series/member Topics. Multiple languages may appear in one document; each Series and all its children have one language. Do not infer language from text or current selector.

Images/cover IDs, audio, segments, voice/rate, progress, publication status, internal IDs, userId, versions, timestamps and explicit positions are not import fields. New covers absent; normal Editor defaults for voice/rate when user prepares draft. IDs/timestamps/version/positions assigned by server. No separate Chapter import DTO with independent content rules. Imported drafts have null reading status; ordinary first publication initializes `new`. No preview or generation claims, vocabulary sync or synthesis during import. Published lifecycle never bypassed.

### 17.4 Typed contract (OpenAPI design input)

```typescript
type Difficulty = "beginner" | "intermediate" | "advanced";
type ImportItemFields = {
  title: string;
  text: string;
  description?: string | null;
  difficulty?: Difficulty | null;
  topics?: string[];
  notes?: string | null;
  isFavorite?: boolean;
};
type ImportStandaloneItem = ImportItemFields & { languageCode: string };
type ImportChapter = ImportItemFields & { languageCode?: string };
type ImportSeries = {
  languageCode: string;
  title: string;
  description?: string | null;
  topics?: string[];
  isFavorite?: boolean;
  items: ImportChapter[];
};
type LibraryImport = { items: ImportStandaloneItem[]; series: ImportSeries[] };
type LibraryImportResult = {
  standaloneItemsCreated: number;
  seriesCreated: number;
  chaptersCreated: number;
  topicsCreated: number;
};
```

No implicit null for nonnullable optional fields (`topics`, `isFavorite`, arrays, language); omission uses defaults. The strict OpenAPI schema must reject additional properties and check lengths using correct Unicode units server-side (UTF-16 for text, code points for metadata). A JSON schema length keyword alone may not enforce UTF-16. Draft import requires nonblank content unlike ordinary interactive incomplete draft save.

### 17.5 Atomicity, duplicates and retries

Duplicate item/Series titles and identical texts are allowed; no title/hash matching, merge, overwriting, skip-invalid or per-record partial success. Deliberate new import creates new independent records. Validate all syntax/types/domain fields before persistence; check database-dependent invariants inside transaction. Failure rolls back all creations including Topics and associations; retain input. Error example using existing envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Check the highlighted fields.",
    "details": {
      "fields": [
        {
          "path": "series[0].items[2].difficulty",
          "code": "invalid_value",
          "message": "Expected beginner, intermediate or advanced."
        }
      ]
    },
    "requestId": "example-request-id"
  }
}
```

Success response example:

```json
{
  "standaloneItemsCreated": 1,
  "seriesCreated": 2,
  "chaptersCreated": 2,
  "topicsCreated": 1
}
```

Use existing idempotency infrastructure: stable UUID key per explicit attempt, immutable payload/intent, owner and operation scoped key/hash, durable replay result in same transaction as imported content. Same key/same intent returns original confirmed result during retention; same key/different intent conflicts. A new deliberate import uses a new key. No blind retry on unknown result, including after expiry. No dedicated import history table, staging records, content-hash deduplication, worker or merge framework. See §20 and §21.

## 18. LIS-18 — Series import

**LOCKED — same JSON import and A: create new content only.** New Series may contain zero or more ordinary item definitions. Required nested `items` array preserves exact order; first member position 1. One transaction creates parent metadata/Topics, ordinary drafts/Topics and associations; no partial parent or orphaned item if any step fails. Root `items` remain standalone. Chapter title duplicates permitted. Nested Series and references to existing item/Series IDs not supported. No implicit attachment by title, language or Topic.

To add imported chapters to an existing Series, import them in the root `items` array with explicit language and use existing Add existing items multi-selection to append in confirmed selection order. Direct append import from management, import into an existing Series by ID and an extra import route are excluded. This explicitly narrows v4's earlier proposed append-import capability. All other ordering rules remain unchanged.

## 19. LIS-19 — Export and content portability

**RESOLVED — Option A: No export.** No Library item/Series JSON export, full Library export, media ZIP package, export actions/page/API/schema/job/history or portable identity/progress restoration in this release. Do not implement symmetric export simply because JSON import exists. Existing audio download, Vocabulary behavior and consistent PostgreSQL + media backup/restore remain unchanged. Backup is not content portability.

## 20. LIS-20 — Database, API and client architecture

**LOCKED.** Two new tables, three new item columns, no new runtime services or workers. Independent entities within existing Library domain; unified discovery read projection; reuse current audio, Editor, Topic and vocabulary workflows. Owner accepted playback-start status persistence and status preservation on revised source. Layouts and examples below are implementation contracts/directions; generated code and physical migrations must be validated in actual repository.

### 20.1 Database model and constraints

PostgreSQL, pgx/v5, sqlc, reviewed SQL migrations. SQL snake_case; JSON camelCase. Existing owner/language/media constraints apply.

**New `library_series`:**

| Column | Type | Null/default/constraint |
|---|---|---|
| id | UUID | PK, server-assigned |
| user_id | UUID | NOT NULL, owner FK |
| language_code | TEXT | NOT NULL, learning language FK |
| title | TEXT | NOT NULL, nonblank 1–120 code points |
| description | TEXT | Nullable, ≤1,000 code points |
| cover_image_id | UUID | Nullable, existing media FK and owner validation |
| is_favorite | BOOLEAN | NOT NULL DEFAULT FALSE |
| version | INTEGER | NOT NULL DEFAULT 1, positive |
| created_at | TIMESTAMPTZ | NOT NULL |
| updated_at | TIMESTAMPTZ | NOT NULL |

Unique `(id,user_id,language_code)` for composite membership FK. No unique title constraint. Language immutable after creation (service guards and FK consistency).

**New `series_topics`:** `series_id UUID NOT NULL` FK, `topic_id UUID NOT NULL` FK, PK `(series_id,topic_id)`, cascade association removal when parent/Topic deleted (not Topic entity deletion when Series deleted); same owner and max 10 enforced using existing Topic service/transaction pattern. Reuse existing media reference infrastructure; audit cleanup queries to include Series cover references.

**Extend `library_items`:** nullable UUID `series_id`, nullable integer `series_position`, nullable text `reading_status`. Draft status null; published status valid three-state value; first publication sets `new`. Use following constraint shape (adapt to actual schema names):

```sql
-- Proposed constraint definitions for reviewed migration; not a standalone migration.
ALTER TABLE library_series
  ADD CONSTRAINT library_series_owner_language_key
  UNIQUE (id, user_id, language_code);

ALTER TABLE library_items
  ADD CONSTRAINT library_items_series_fk
  FOREIGN KEY (series_id, user_id, language_code)
  REFERENCES library_series (id, user_id, language_code)
  ON DELETE RESTRICT,
  ADD CONSTRAINT library_items_series_membership_check
  CHECK (
    (series_id IS NULL AND series_position IS NULL)
    OR (series_id IS NOT NULL AND series_position IS NOT NULL AND series_position > 0)
  ),
  ADD CONSTRAINT library_items_series_position_key
  UNIQUE (series_id, series_position) DEFERRABLE INITIALLY IMMEDIATE,
  ADD CONSTRAINT library_items_reading_status_check
  CHECK (
    (published_at IS NULL AND reading_status IS NULL)
    OR (published_at IS NOT NULL AND reading_status IS NOT NULL
        AND reading_status IN ('new', 'in_progress', 'completed'))
  );
```

Default MATCH SIMPLE permits standalone rows with null Series ID. Owner and language remain nonnull per existing schema. Explicit paired-null check avoids SQL UNKNOWN permitting half-membership; published reading check explicitly rejects null. Defer named uniqueness in transactions modifying positions where intermediate collisions are possible; final unique and positive positions required. Contiguity (1…N) enforced by service transaction, not merely unique constraint. Delete explicitly detaches first; no member cascade. Topic/cover owner checks follow existing baseline. Do not add triggers unless demonstrated necessary; enforce all write paths in focused service operations.

### 20.2 Migration and persisted/derived boundary

Migration forward, reviewed SQL, existing backups first. New columns initially nullable; all old items standalone (`series_id`, `series_position` null). Backfill published rows `new`, drafts null; then enforce checks. Preserve UUIDs, content versions, Favorite, timestamps, source, audio bytes/fingerprints/timings, revisions, vocabulary, Topics, existing local resume. No inferred historical completion, regeneration or media migration. Existing published media failure does not affect backfill. Repeat startup seed does not reset anything. Verify clean and populated migration with real PostgreSQL.

Persist identity, metadata, Topics, Favorite, version, membership and position, item reading status. Derive Chapter number, Series difficulty range, status, counts, percentage, validated duration, continuation target, neighbors and publication availability. No Series progress field/table, separate Chapter entity, read-model materialized view, materialized counters or additional status-version column.

Initial indexes: `library_series(user_id,language_code,created_at,id)`, unique membership `(series_id,series_position)` (already supplies ordered index), `series_topics(topic_id,series_id)` (reverse; PK provides forward). Retain existing item indexes. Add only measured useful indexes. No search engine/Redis.

### 20.3 Backend responsibilities

Keep Go modular monolith; thin Gin handlers → application services → sqlc/pgx; no new microservice, framework, event bus, repository abstraction or CQRS infrastructure. Item and Series remain distinct domain types in existing `library` package. `contentimport` small orchestration package coordinates transaction-aware Library and Topic functions (no internal HTTP calls, no independent commits). Read projection is a logical responsibility within Library, not required extra service/package. Reuse ordinary source/metadata validation and generation/publication logic. Avoid circular dependencies; pass context, use explicit transaction-bound queries, map DB types to DTOs.

Suggested layout (adapt to actual code):

```text
backend/
  internal/
    library/
      item.go
      series.go
      membership.go
      reading_status.go
      queries.go
      validation.go
    contentimport/
      import.go
      payload.go
      validation.go
    topics/ vocabulary/ generation/ tts/ media/ httpapi/ persistence/
  db/
    migrations/
    queries/   # library.sql, series.sql, items.sql
  api/openapi.yaml
```

Service operations include createSeries, updateSeriesMetadata, deleteSeries, addItemsToSeries, removeItemFromSeries, moveItemToSeries, reorderSeriesItems, focused setFavorite/setReadingStatus and existing ordinary item create/publish/delete (extended for membership). No all-in-one aggregate editor save. Strict JSON decoder, typed errors, owner resolved internally, size and time bounds, metadata-only logs, no secret/source/path leakage, same-origin loopback security. Keep external synthesis/file operations outside long transactions; release orphan media after commit using reference checks.

### 20.4 REST API operation inventory

Prefix `/api/v1`; design-first OpenAPI 3.1, generated SolidJS TypeScript, handler/contract tests. Existing endpoints unaffected except explicit extensions. `:id` denotes UUID path parameter (use `{id}` in OpenAPI).

| Method | Path | Contract |
|---|---|---|
| GET | `/library` | Unified language-scoped read, filters, sort, paging, discriminated union |
| GET | `/series` | Language-scoped listing/selection; lightweight metadata and version, bounded paging/search |
| POST | `/series` | Create empty Series + Topics |
| GET | `/series/:id` | Series summary + all ordered lightweight chapter summaries |
| PATCH | `/series/:id` | Versioned metadata update only; language immutable |
| DELETE | `/series/:id` | Version-checked detach all and delete |
| PUT | `/series/:id/favorite` | Explicit set bool, independent of metadata version |
| POST | `/series/:id/items` | Atomic append of selected standalone UUIDs |
| PUT | `/series/:id/order` | Exact full ordered membership list, versioned |
| PUT | `/items/:id/series` | Focused add/move/detach one item |
| PUT | `/items/:id/reading-status` | Manual set or conditional auto transition |
| POST | `/import/library` | Single atomic JSON import, UUID Idempotency-Key, counts result |

Retain `/items` item-specific listing, support selecting same-language standalone candidates via membership predicate; no Series objects in ordinary item list. Extend `POST /items` and direct `POST /items/publish` (new item only) with explicit optional `seriesId` and compatible language. Saved-draft publication does not change membership. Existing draft edit, revision and Favorite mutations must not accept membership/reading fields in stale broad updates. Existing item deletion extended atomically for gap closure and parent version change. Item detail includes optional/nullable Series context. Existing audio routes/Reader URLs unchanged. No export endpoints.

**Request/response conventions** (concrete supporting DTO refinements for implementation; use canonical OpenAPI and existing envelopes):

```typescript
type UUID = string;
type SeriesMetadataCreate = {
  languageCode: string;
  title: string;
  description?: string | null;
  coverImageId?: UUID | null;
  topicIds?: UUID[];
};
type SeriesMetadataPatch = {
  expectedVersion: number;
  title?: string;
  description?: string | null;
  coverImageId?: UUID | null;
  topicIds?: UUID[];
};
type SetFavorite = { isFavorite: boolean };
type AddSeriesItems = { expectedVersion: number; itemIds: UUID[] };
type ReorderSeriesItems = { expectedVersion: number; orderedItemIds: UUID[] };
type SetItemSeries = {
  // Current membership and version are preconditions, not authority.
  expectedSeriesId: UUID | null;
  expectedSourceVersion: number | null;
  seriesId: UUID | null; // null detaches
  expectedDestinationVersion: number | null;
};
type SetReadingStatus =
  | { mode: "manual"; readingStatus: ReadingStatus }
  | { mode: "automatic"; readingStatus: "in_progress" | "completed"; audioAssetId: UUID };
type ReadingStatusResult = { id: UUID; readingStatus: ReadingStatus };
```

These names for preconditions and automatic/manual discrimination are consolidation defaults: equivalent consistent OpenAPI shapes acceptable if behavior unchanged. For Series DELETE use expected version as explicit precondition (e.g. required `expectedVersion` query parameter rather than relying on a DELETE body); for member deletion reuse existing item deletion semantics and validate expected membership/Series version when shown in confirmation. Create chapter is append intent, lock and revalidate live parent/language rather than requiring unrelated metadata version; if user confirmed version-sensitive consequences, honor them. New creation follows existing creation/publish response and idempotency conventions. Add/reorder/move/detach responses confirm affected Series IDs, versions, membership/positions (or reload their authoritative detail once after confirmed success); no per-chapter requests. PATCH omission preserves, explicit null clears nullable fields; [] clears Topic associations. No implicit language or Favorite changes. Normal successful create returns 201; reads/updates 200; deletion 204; import 200 with counts (replay same result). Exact status/DTO mapping must be consistent in OpenAPI and existing conventions.

Version conflicts 409, invalid field/state typed 400 or existing 409 invariant error; missing/unowned resource 404; request cap 413; unsupported media 415; safe 500/503; use existing sanitized error envelope and request ID. `IDEMPOTENCY_KEY_REUSED` 409 on changed intent. Do not expose other-owner records. A failed conditional automatic status precondition due solely to obsolete asset/current state can return current confirmed state without mutation; draft rejects status writes. Distinguish confirmed success/failure/unknown outcome. No silent writes queued offline.

**Import:** §17 exact root schema; `Idempotency-Key: <UUID>` required. Import-specific body ceiling 1,000,000 bytes; default ordinary JSON cap remains existing 100 KB. Validate actual encoded bytes before allocation/decoding beyond bound. No arbitrary maximum chapter count as product rule; unusually large reorder or association requests must fit a documented bounded operation-specific limit (see open engineering gates). Avoid creating Series too large for supported management operations without a viable bounded request strategy.

### 20.5 Read projections and query contract

Unified read example:

```http
GET /api/v1/library?languageCode=zh-CN&type=all&page=1&pageSize=8
```

Reuse existing query spelling and defaults for search, Topics, difficulty, Favorites, publication availability, sort; add `type=all|series|items` and reading status (`new|in_progress|completed`, absent/all = no restriction). Preserve distinction absent difficulty vs explicit Unspecified (choose documented query sentinel). Use existing URL filter naming (`search` in UI, canonical API parameter in OpenAPI). Type, language and filters validated; stable sorting before page. Existing `/items` filters unaffected except requested extensions. `GET /series` requires language for selection, but detail by UUID uses stored language. Initial page 8, existing upper bound. All query parameters, enumerations and exact array serialization must be frozen in canonical OpenAPI before coding client.

```typescript
type ReadingStatus = "new" | "in_progress" | "completed";
type PublicationStatus = "draft" | "published";
type DifficultyRange = { min: Difficulty; max: Difficulty };
type ChapterReference = {
  id: UUID;
  title: string | null;
  position: number;
  publicationStatus: PublicationStatus;
  readingStatus: ReadingStatus | null;
};
type LibrarySeriesSummary = {
  id: UUID;
  languageCode: string;
  title: string;
  description: string | null;
  coverImageId: UUID | null;
  isFavorite: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  topics: TopicSummary[]; // existing public DTO
  itemCount: number;
  publishedItemCount: number;
  draftItemCount: number;
  completedItemCount: number;
  inProgressItemCount: number;
  newItemCount: number;
  completionPercentage: number | null;
  totalDurationMs: number; // sum of known valid durations; zero if none
  durationIncomplete: boolean; // true when any published duration unknown/invalid
  difficultyRange: DifficultyRange | null;
  readingStatus: ReadingStatus | null;
  suggestedItemId: UUID | null; // shared policy, derived
};
type SeriesChapterSummary = {
  itemId: UUID;
  position: number;
  title: string | null;
  difficulty: Difficulty | null;
  publicationStatus: PublicationStatus;
  readingStatus: ReadingStatus | null;
  durationMs: number | null;
  isFavorite: boolean;
};
type LibrarySeriesDetails = {
  series: LibrarySeriesSummary;
  chapters: SeriesChapterSummary[];
};
type ItemSeriesSummary = { id: UUID; title: string; position: number };
// Extend existing LibraryItemSummary with readingStatus: ReadingStatus | null
// and series: ItemSeriesSummary | null. Retain existing ordinary item fields.
type LibraryEntry =
  | { kind: "item"; item: LibraryItemSummary }
  | { kind: "series"; series: LibrarySeriesSummary };
type LibraryResponse = {
  entries: LibraryEntry[];
  total: number;
  page: number;
  pageSize: number;
};
```

Projection names above extend approved conceptual shapes; `durationIncomplete` explicitly implements approved incomplete-duration reporting, and suggested ID implements shared continuation. Do not persist them. Keep exact raw percentage for projection and format at UI per §15. If zero published, omit duration/percentage presentation as appropriate; if all published audio unknown, show unavailable rather than verified 0. Use publication timestamp for eligibility independent of media. Existing validated audio duration metadata is the source; reconcile missing/corrupt assets through existing media integrity mechanisms and mark known missing/invalid durations incomplete. Do not decode every recording or perform expensive per-card filesystem work on every list request. Ensure integrity evidence supports what UI claims; verify missing-media strategy in implementation.

SQL: independent item and Series eligibility predicates scoped to owner/language, common projection and `UNION ALL`, stable sort (created_at/title plus kind+UUID), total count and pagination after filtering/union. Avoid separate pagination/merge or all-row client aggregation. Aggregate member counts/difficulty/durations independently of Topic joins to avoid multiplying rows. Use set-based SQL and small Go mapping functions. Only fetch needed columns. Count and result page use coherent snapshot (single statement or appropriate read transaction). Series details and navigation likewise coherent; no per-row API fan-out. No persisted next/previous or cached progress. Use measured plans, existing performance budget.

### 20.6 Reader context

Extend existing item detail response for mounted Reader:

```typescript
type SeriesContext = {
  id: UUID;
  title: string;
  position: number;
  totalItems: number;
  previousItem: ChapterReference | null;
  nextItem: ChapterReference | null;
  chapters: ChapterReference[];
};
// item detail adds:
// readingStatus: ReadingStatus | null;
// seriesContext: SeriesContext | null;
```

Standalone receives `seriesContext: null`. Embed context in item detail (not separate request or full Series details). Derive strict adjacent references including draft positions. Read item and context from coherent snapshot; only lightweight navigation fields, no full other chapter text/audio. Mounted Reader freezes context for membership/navigation; own reading status control and existing metadata behaviors continue. Targeted revalidation must not replace frozen navigation during same mount; fresh item UUID/reload fetches fresh context. Ordinary item Reader remount/asset resume/dirty guard as §10.

### 20.7 SolidJS architecture

Feature-oriented, thin routes, external published SolidJS UI package; no direct Kobalte/Tailwind, second state/cache framework or app-level generic UI reimplementation. Generated TS from canonical OpenAPI; existing fetch wrapper/typed errors. Use Solid signals/store for local input, memos for derivation, existing resources/router query strategy (one authoritative retrieval path). Revalidate targeted projections on confirmed changes; keep loading/stale/failure semantics. Do not mirror backend data into global state.

```text
src/
  routes/ library/ series/ reader/ create/ import/ vocabulary/
  features/
    library/      # unified discovery, filters, cards; ordinary item operations
    series/       # details, metadata dialog, management, membership operations
    reader/       # navigation header, picker, existing playback
    editor/       # explicit creation context, existing lifecycle
    content-import/ # reuse existing Import page components
    vocabulary/ topics/
  shared/api/     # generated contracts, existing transport
```

Candidate components (adapt file boundaries): `LibraryItemCard`, `LibrarySeriesCard`, `ReadingStatusControl`, `LibraryFilters`, `SeriesOverview`, `SeriesChapterList`, `SeriesChapterRow`, `SeriesMetadataDialog`, `SeriesManagementActions`, `AddItemsDialog`, `SeriesNavigation`, `ChapterPicker`, `LibraryContentImport`. Shared status presentation in item/Series cards, only item status editable. Generic buttons/dialogs/popovers/accessible controls owned by UI library; domain behavior by TaoTale. Reorder dependency selection after verification of existing library/native options; no new framework by default.

| State | Owner |
|---|---|
| Metadata, membership, status | Backend |
| Derived aggregates | Backend read projection |
| Library filters/page | URL |
| Management mode, candidate drag order | Local Solid signal |
| Dialog/import input and errors | Local component state |
| Reader Series context | Per-mount snapshot |
| Resume | Existing item+asset local storage |

Routes: `/library`, `/series/:seriesId`, `/items/:itemId`, `/create`, `/create?seriesId=...`, `/create?draftId=...`, `/items/:itemId/edit` and existing revision query, existing `/import`. No nested Reader, dedicated Series manage route or new global store. Backend validates explicit Series context on save. Preserve existing Editor input and guards. Keep audio mounted during status/Favorite/theme/overlay changes; remount entire Reader only for changed item identity. Stop outgoing listeners/fetch and guard stale responses. No new runtime service, worker, cache or UI framework.

### 20.8 Transactions, concurrency and versions

| Mutation | Transaction scope |
|---|---|
| Create Series | Metadata + associations |
| Edit Series metadata | Expected version + requested fields + associations |
| Create chapter | Ordinary draft/direct publication + parent lock + append |
| Add multiple | Validate all candidates + lock + append in selection order |
| Remove | Detach + close gap |
| Move | Source/destination locks + detach/reposition/append |
| Reorder | Exact membership set + expected version + all changed positions |
| Delete member | Ordinary item deletion + gap closure |
| Delete Series | Expected version + detach all + delete metadata/joins |
| Import | Replay reservation/result + Topic resolution/creation + all new Series/items/joins |

Use one `pgx.Tx`, `sqlc` transaction-bound queries, explicit commit/rollback. No external TTS or long filesystem work in SQL transaction. Serialize membership mutations with affected Series row locks. For cross-Series moves acquire parent locks in deterministic UUID order; then lock affected item rows in deterministic order and recheck membership, owner/language, expected versions. Existing item deletion/publication/creation paths must follow same ordering when touching membership; for preliminary membership discovery, recheck after locks, reject/restart safely rather than lock new parent out of order. Standalone-to-Series races lock destination then candidate item; recheck not already member. Series deletion locks parent before affected items. Competing operations from multiple tabs cannot allocate duplicate positions, steal members or overwrite stale user intent. Defer uniqueness when swapping/renumbering; validate exact IDs and contiguous final sequence. No-op reorder/same-destination move do not increment versions; invalid duplicate add rejects. Deletion reconfirms if displayed membership changed. Existing media, item version and idempotency locks retain compatible ordering; test deadlock/race cases rather than relying on single-user deployment.

| Change | Series version / updated_at | Item content version / updated_at |
|---|---|---|
| Series metadata | Increment/update | Unchanged |
| Membership add/remove/create/delete or changed order | Increment/update affected parent(s) once per operation | Unchanged by membership itself |
| Move | Increment/update both parents | Unchanged by move |
| Series Favorite | Unchanged | Unchanged |
| Item reading status/Favorite | Unchanged | Unchanged |
| Item content edit, publication, revision, regeneration | Unchanged by member change alone | Existing lifecycle rules |

New items/Series get existing creation timestamps/version defaults; new Series import writes its initial complete membership without multiple externally visible intermediate versions. Existing metadata edits remain optimistic; focused updates cannot overwrite status/Favorite/membership. Sort Newest by creation, not updated_at. No Series timestamp derived from last chapter. Refresh derived projections on member publication/content/status even if Series version unchanged (version is mutation precondition, not projection cache key).

**Reading-status concurrency:** manual focused setter for published item, explicit valid state. Automatic conditional `UPDATE` scoped to owner, published state, matching active asset ID and allowed forward transition. `in_progress` updates only `new`; `completed` updates `new`/`in_progress`; completed replay no-op. Return confirmed current status if no transition required; obsolete asset never alters status. Manual choice in same mounted Reader takes precedence, suppress further auto writes; serialize or wait for pending earlier auto to finish before submitting manual. Handle unknown outcomes by authoritative reload/reconciliation, not blind retry. Across tabs no global manual-wins guarantee; conditional transitions and active asset guard suffice. Failed automatic write is not confirmed; surface actionable error and allow explicit retry of still-applicable intent. No repeated tick-driven writes or unload dependency. Preserve status through revised text/asset publication; first publication sets `new` atomically with existing READY validation.

**Import replay:** reuse existing idempotency table, key uniqueness/hash policy; claim and durable response transactionally with imported records. Concurrent same-key requests must not each create records (unique key + lock/read after conflict). Confirmed success replay only within configured retention (baseline historical 24h starting policy; verify actual retention). No additional import history table. On expired uncertain attempt, report inability to prove prior success and require explicit user decision before new-key import; never silently replay as new. Keep only needed counts/key/hash and safe metadata; no raw content in logs. Normal DB failure rolls back claim and batch unless existing idempotency mechanism records a confirmed failure separately; retry safe only if outcome known or valid same-key replay.

### 20.9 Validation, operational boundaries and engineering gates

Series title 1–120 Unicode code points, description ≤1,000, Topics ≤10, cover existing 1,000,000 bytes inclusive and supported formats/dimensions, enabled language. Imported items require title/text, reuse current item text cap (baseline 1,500 UTF-16; do not change provider limits here), metadata limits, three difficulties, exact source. Import JSON 1,000,000 encoded bytes inclusive. No arbitrary product chapter maximum, but HTTP body/request processing bounded. Reject malformed/unknown fields, invalid type, Unicode, unsupported languages, foreign owner/media/Topic IDs; no truncation or silent normalization of source. Existing origin/host protections, safe media, logs, backup and local-only operation apply. Existing audio downloads retained.

Implementation gates, not reopened product decisions: inspect repository (actual SQL names, current import and idempotency infrastructure, current UI library/reorder support); author canonical OpenAPI with exact parameter names, limits and DTO validation; verify large-order/association requests fit bounded operation-specific requests without making large Series unmanageable; decide concrete safe body cap for those operations using measured existing size/data; verify actual replay retention and expiry behavior; confirm media-integrity reporting without false duration claims; test SQL/lock order and accessible handle mechanics. No external provider research or live code inspection was performed during discovery. These gates must be completed in milestones before release, not filled by unverified assumptions.

## 21. LIS-21 — Edge cases, acceptance and release contract

**LOCKED — all proposed behaviors and acceptance criteria approved, plus mandatory visible status on every Library item and Series card.** These are requirements to verify, not test results. Keep ordinary workflows simple; recover through existing mechanisms. No additional user-facing features or persisted state are authorized by edge-case handling.

### 21.1 Series lifecycle

| Scenario | Required behavior |
|---|---|
| Create empty Series / remove last member | Valid empty entity; preparation actions; no progress or reading action. |
| Delete empty Series | Ordinary confirmed deletion. |
| Draft-only | Show drafts, no reading action or percentage. |
| All published complete, drafts remain | Completed for available content; show drafts remaining. |
| Add new unread published chapter to previously completed Series | Recalculate In progress (unless there were no eligible chapters before). |
| Remove/delete completed member | Recalculate progress, preserve detached item state. |
| Delete Series with members | All items survive standalone; Topic joins/Series metadata removed; safe cover cleanup. |
| Broken/missing cover | Stable placeholder. |
| Delete custom assigned Topic | Remove joins, preserve Series and items. |
| Empty/draft/published card | Every card displays applicable status, including explicit availability when reading status null. |

### 21.2 Membership and order

| Scenario | Required behavior |
|---|---|
| Add same member twice / member of another Series | Reject; explicit Move required for other Series. |
| Cross-language/owner association | Reject; no data leakage or writes. |
| Batch has invalid/missing/duplicate/ineligible item | Reject whole batch. |
| Move between Series | Preserve identity, independent item data, source/audio/vocabulary/cover/Favorite/status/resume; append destination and close source gap. |
| Move to same Series | No-op; no version/timestamp bump (subject to valid preconditions). |
| Remove/delete middle chapter | Close gap, retain canonical numbering. |
| Drop at original position / invalid drop / cancel | No write; restore confirmed order. |
| Reorder duplicates/missing/unknown IDs | Reject; no membership changes. |
| Concurrent reorder/membership mutation | Stale version conflict, fetch latest, explicit reapply. |
| Destination deleted during creation | Preserve Editor input; explicit standalone or other eligible destination. |
| Database failure at any step | Whole operation rollback. |

Every successful membership operation leaves paired nullability, exclusive same-owner/language association, unique positive contiguous 1…N positions. No partial transfer or cascade member deletion. Test deferrable uniqueness, concurrent append and two-tab move/reorder/delete races against real PostgreSQL. Test lock order with opposite moves and membership rechecks after locks.

### 21.3 Reader/navigation

| Scenario | Required behavior |
|---|---|
| Standalone Reader | No Series controls. |
| Direct member URL / fresh mount | Current stored parent/position context, regardless of origin or global selector. |
| First/last chapter | Corresponding adjacent action disabled; last offers Series overview. |
| Adjacent draft | Block corresponding sequential action, explain; no skip. |
| Published after draft | Direct picker/details/link access permitted. |
| Change item UUID | Full Reader remount, stop/dispose old audio, restore only valid new resume; no autoplay. |
| Dirty Notes | Existing Save/Discard/Stay, cancel preserves Reader. |
| Concurrent reorder/move/detach/delete parent | Preserve mounted navigation snapshot; new mount refreshes; stale parent link recovery. |
| Displayed destination moved/reordered | Follow displayed UUID, not current position. |
| Destination removed or draft | Ordinary missing/draft recovery, no stale substitution. |
| Missing/corrupt audio | Readable exact text, unavailable timing/playback disabled, manual status/vocabulary still work. |
| Audio end | Status transition only, no next or autoplay. |
| Status/Favorite/theme/overlay change | No Reader remount or audio reset. |

### 21.4 Reading status

| Scenario | Required behavior |
|---|---|
| Migrate or initially publish | Existing published/new publication `new`; draft null. |
| Open without play / restore resume / seek paused | No start transition. |
| Actual playback advances | Persist `in_progress` once if new; no minimum coverage. |
| Pause / exit midway | Earlier confirmed progress remains; no exit-dependent required write. |
| Native end | Persist completed for current asset; no automatic navigation. |
| Replay completed | Never auto downgrade. |
| Manual choice/reset/complete | Confirmed selected state; possible without audio. |
| Manual selection during current Reader | Suppress subsequent auto writes and serialize pending operations. |
| Delayed auto in-progress after completed | Conditional no-op. |
| Delayed event from replaced audio asset | No mutation. |
| Revised source or audio / move/detach | Preserve status. |
| Failed or unknown status write | Keep/show confirmed state or uncertainty; reconcile, actionable retry; no false success. |
| Concurrent tabs | Conditional forward transitions and current asset guard, no global manual-wins guarantee. |

Status does not advance content version or updated_at, alter fingerprint, affect Vocabulary state or depend on resume. No status history/session or extra version column.

### 21.5 Import

| Scenario | Required behavior |
|---|---|
| Standalone only / Series only / mixed | Valid single envelope. |
| Empty Series | Valid nested empty items array. |
| Both root arrays empty | Nothing to import; no writes. |
| Syntax/UTF-8/Unicode invalid, missing required/wrong type/unknown field | Reject whole batch with actionable path where applicable. |
| Blank title/text, unsupported language, chapter language mismatch, invalid difficulty | Reject. |
| Exact original source includes whitespace/newlines/supplementary characters | Preserve; correct UTF-16 cap and metadata code-point checks. |
| Missing Topic | Create using existing custom Topic policy. |
| Existing Topic differing capitalization / duplicate names | Reuse normalized identity, deduplicate per entity, enforce max 10. |
| Duplicate title/text | Allowed new independent records. |
| Import size 1,000,000 bytes / 1,000,001 | Inclusive cap (otherwise validate); reject over limit atomically. |
| Mid-batch database failure | Roll back all content, associations and new Topics. |
| Same-key same payload within retention / concurrent replay | Return original success, no duplicate. |
| Same key changed payload | Conflict. |
| Unknown outcome after replay retention | Do not blindly retry; explain uncertainty. |
| Explicit new key reimport | New independent records; never overwrite. |
| Imported content | Ordinary drafts only; no paid TTS, no progress, no invented audio. |
| Append to existing Series | Via root standalone import and multi-select association, not direct ID/title import. |

No per-record skip, merge, content-hash dedup, separate history or export. Preserve failed input; count confirmed creations only.

### 21.6 Unified Library and card presentation

| Scenario | Required behavior |
|---|---|
| Default All / Items / Series | Default only parent + standalone; Items includes members; Series only. |
| Substantive filter or title search in All | Include independently matching member cards with parent/true position. |
| Match chapter title only / parent title only | Matching chapter / parent respectively; no expansion. |
| Favorite parent/member | Independently matches; no propagation. |
| Beginner + Advanced members, no Intermediate | Does not match Intermediate. |
| No classified members | Matches explicit Unspecified. |
| Classified + unclassified members | Does not match Unspecified at Series level. |
| Mixed drafts and published | Matches both availability filters. |
| Advanced draft + Beginner published | Matches Advanced AND Has published at Series level; no same-member claim. |
| Empty/draft-only with specific reading status filter | No match. |
| Topic filters | Own Topics only; OR within, AND across groups. |
| Sorting/page/default language alone | No unintended member visibility. |
| Every card in every view | Visible status icon/label or explicit availability; no hover dependence. |
| Last result removed / filters changed | Clamp valid page / reset page 1. |
| Favorite/status changed | Refresh projections, preserve creation-based sort. |
| Same titles/timestamps across types | Deterministic stable tie-breaker, no missing/duplicate pages. |

Server filters and sorts before combined pagination. No per-card queries or redundant stored aggregates. Test status labels with empty, draft-only, mixed, completed, missing audio and chapter results at desktop/tablet widths.

### 21.7 Error handling and recovery

| Failure | Required recovery |
|---|---|
| Initial details/Library load | Skeleton then data or actionable Retry; no false empty. |
| Background refresh failure | Retain safe previous confirmed data and error indicator. |
| Metadata save / import validation | Preserve dialog/JSON and field errors; focus accessible errors. |
| Confirmed reorder failure | Restore confirmed order, retry. |
| Uncertain reorder/membership outcome | Fetch authoritative state/version before reapply. |
| Version conflict | Refresh, notify, let learner explicitly reapply or reconfirm. |
| Lost import response | Same key/intent recovery within retention; no duplicate. |
| Series deletion fails | Preserve Series/members, no success feedback. |
| Network/backend unavailable | Explicit failed/unknown writes; no offline queue. |
| Restart | Committed data durable; existing generation recovery unaffected. |
| Cover/audio release | Reference-safe cleanup, no loss of shared/member media. |

No global Undo, automatic merges, persistent mutation queues, background repair workers or new recovery framework.

### 21.8 Statistics and accessibility

Use exact completed/published counts, whole-percent rounded display (clamp 100 to 99 if unfinished), no percentage when P=0. Sum milliseconds before formatting; indicate incomplete published duration and don't invent timing or falsely mark missing audio as draft. Difficulty min/max all classified members. Show explicit Empty/Draft only/Completed + drafts remaining labels. Use existing semantic tokens, accessible controls, focus management and live messages; no color-only status. Reorder same handle supports mouse, tablet touch, keyboard and single-pointer non-drag pick-and-place. No visible separate up/down buttons. Validate at supported desktop/tablet viewports, zoom/reduced motion, keyboard and focus retention under reorder/selection/deletion/error. UI library owns generic mechanics; TaoTale owns domain behavior. Phone-specific QA remains excluded under baseline scope.

### 21.9 Test strategy and evidence

**Approved M8 amendment, 16 December 2026.** Keep lazy loading. Apply the 115 KiB JavaScript limit to each complete cold route and enforce a separate 170 KiB cap across all shipped JavaScript files. Keep the 12 KiB total CSS limit. Use independent gzip measurements and include shared dependencies in each route that loads them. See the [release register](../records/series-M8.md).

Extend existing Go unit/race tests, real PostgreSQL/sqlc integration, Gin/OpenAPI contract tests, SolidJS component tests and Playwright/browser E2E. Use existing representative fixtures (baseline F7 ~1,000 published items, 100 drafts, 10,000 vocabulary entries and 100 Topics) plus empty, draft-only, mixed, completed, multilingual Series, duplicate title/timestamp ties, missing media, unclassified difficulties and draft gaps. Exercise malformed imports and Unicode boundaries. Run rollback/fault injection, concurrent operations, migration on clean/populated DB, restart and paired backup/restore. Routine CI uses mock/test provider, no paid calls; existing real-provider gates remain unaffected. Test status and Favorite mutation while playback active without remount, exact source/timing invariants and old revision asset preservation.

Retain existing performance and accessibility targets in spec 12 (provisional budgets measured on reference environment). No N+1 chapter/Topic queries, full chapter text/audio in summaries, per-tick mutation, whole Library merge in client, or persistent aggregate synchronization. Inspect SQL plans for representative data, coherent pagination and aggregate correctness. Measure before adding indexes or dependencies. Use accessibility automation plus manual keyboard/pointer/tablet tests. Release evidence includes actual test counts/pass/fail/skip, code/migration/OpenAPI hashes, UI package version, browser matrix, query/performance measurements, restore proof and known limitations. No unexecuted test counted as passing.

### 21.10 Acceptance register (release gates)

All criteria below are **unverified until implementation**. The milestone plan maps each to delivery and verification. AC-07/08/14/30 explicitly include the final owner card-status requirement; no renumbering of approved AC-01–30.

| ID | Acceptance criterion |
|---|---|
| AC-01 | Create and edit empty Series via shared metadata dialog; language immutable, own metadata. |
| AC-02 | Create ordinary items within Series through existing draft/direct publish flow; atomic append, no placeholder. |
| AC-03 | Associate multiple same-language existing standalone items in confirmed selection order; atomic rejection of invalid batch. |
| AC-04 | Reorder chapters with immediate persistence, accessible handle, rollback/reconciliation. |
| AC-05 | Move and detach chapters without losing independent item data; gap closure/append. |
| AC-06 | Delete Series while preserving all member items; reference-safe media/Topic cleanup. |
| AC-07 | Unified Library discovery, correct filters/sort/pagination/parent context, visible applicable status on every item and Series card in all views. |
| AC-08 | Independent Favorites and Topics, no cascade, focused controls and visible read-only Series versus editable published-item status. |
| AC-09 | Derived difficulty, status and basic statistics; no false duration/progress or redundant persistence. |
| AC-10 | Correct shared Start, Continue and Read again targets; no autoplay. |
| AC-11 | Strict adjacent chapter navigation and draft handling, direct published selection allowed. |
| AC-12 | Full Reader remount on item change with independent asset-pinned resume and dirty guard; no remount on unrelated updates. |
| AC-13 | Stable per-mount Series navigation snapshot and safe stale destination handling. |
| AC-14 | Actual playback-start In progress and native-end Completed, reflected on cards/projections after confirmation; draft null, no opening-only transition. |
| AC-15 | Manual status override, same-mount precedence, conditional transitions/no automatic downgrade and old-asset rejection. |
| AC-16 | Status preservation through source revisions and membership changes. |
| AC-17 | Unified standalone item and Series JSON import on existing Import page; strict schema and field validation. |
| AC-18 | Empty Series and canonical imported chapter order; standalone association to existing Series. |
| AC-19 | Automatic creation/reuse of normalized Topics with independent associations. |
| AC-20 | Atomic rollback of invalid/failed imports, including new Topics. |
| AC-21 | Safe same-key replay of uncertain imports, conflict on changed payload, no blind replay after retention. |
| AC-22 | Imported items drafts without paid synthesis or fake audio/status. |
| AC-23 | Same-owner and same-language membership integrity. |
| AC-24 | Contiguous, unique, positive chapter positions and paired nullability. |
| AC-25 | Concurrent mutation/stale-version recovery and transactional rollback. |
| AC-26 | Migration preserves existing content, IDs, audio, timestamps, metadata, vocabulary and resume; correct status backfill. |
| AC-27 | Restart and paired backup/restore preserve new domain data and prior assets. |
| AC-28 | Accessible desktop/tablet interactions, including mandatory visible card status and drag/keyboard/non-drag reordering. |
| AC-29 | Existing Library, Reader, audio and Vocabulary regression tests pass. |
| AC-30 | No excluded functionality, separate Series status, redundant persisted aggregates or unnecessary infrastructure; all approved card status requirements met. |

## 22. Cumulative discovery register — 21/21 resolved (100%)

| ID | Area | Final status / outcome |
|---|---|---|
| LIS-01 | Product vision | Locked — sequential contextual learning through content; low cognitive overload; item reading status and import. |
| LIS-02 | Domain model | Locked — Sequential Series, independent ordinary items, no learning context. |
| LIS-03 | Membership | Locked — exclusive 0..1 parent per item; empty/draft members supported. |
| LIS-04 | Metadata | Locked — independent Topics/Favorites/cover; derived difficulty/status/progress. |
| LIS-05 | Order | Locked — explicit contiguous position, derived chapter number, accessible drag handle, immediate persist, append. |
| LIS-06 | Shared learning context | Resolved by LIS-02; none persisted. |
| LIS-07 | Library | Locked — unified hierarchy/filtering/pagination, independent discovery, specialized cards, direct reading actions, mandatory visible status. |
| LIS-08 | Details | Locked — compact overview, ordered rows, shared continuation, explicit in-page management, canonical item routes. |
| LIS-09 | Management | Locked — metadata-first shared dialog, existing Editor, focused membership ops, preserve all members on Series delete, selective bulk. |
| LIS-10 | Reader | Locked — contextual ordinary Reader, strict adjacency, picker, full remount and stable snapshot. |
| LIS-11 | Continuous playback | Resolved — excluded, manual Play per chapter. |
| LIS-12 | Reading status | Locked — three-state published item model, manual/auto, visible cards, filter. |
| LIS-13 | Progress | Locked — actual playback-start persistence and end completion, manual precedence within mount, preserve on revisions, count-derived progress and continuation (LIS-20 amendments). |
| LIS-14 | Vocabulary/grammar | Resolved — no additional integration or persistence. |
| LIS-15 | Statistics | Locked — Basic only, derived. |
| LIS-16 | Native AI | Resolved — deferred. |
| LIS-17 | Item import | Locked — unified JSON, strict validation, drafts, atomicity, auto-create Topics, replay safety. |
| LIS-18 | Series import | Locked — same envelope, empty/populated Series, canonical nested order, new only; existing Series via association. |
| LIS-19 | Export | Resolved — A: excluded; existing backup/audio download unchanged. |
| LIS-20 | Architecture | Locked — two tables/three columns, constraints/transactions, unified SQL projection, REST/OpenAPI, Go/Solid reuse, status persistence/revision decisions. |
| LIS-21 | Edge cases/acceptance | Locked — behaviors/defaults/AC-01–30 approved, status on every Library item and Series card explicitly required. |

## 23. Scope exclusions and implementation handoff

Do not implement nested/shared Series membership, special Chapter entity, Series type hierarchy, course prerequisites, persisted target vocabulary/grammar/AI context, automatic metadata inheritance, Series synthesis/voice/publication lifecycle, continuous playback/autoplay, Series resume/session/history, listening coverage/mastery/scoring, separate statistics page or counters, advanced chapter filters/search, full bulk administration, automatic conflict merge/Undo/offline queue, direct append import or existing-ID import, partial import/merge/dedup/history, content export or ZIP packages. Native AI for Series deferred. No new runtime service/worker, Redis/search engine, generic collection/repository/command framework or global Series store. Existing application baseline exclusions remain unless separately approved outside this feature. Audio generation and audio download, ordinary vocabulary, current Import/Vocabulary behavior, backup/restore and existing local provider integration remain intact.

The companion work plan sequences discovery closure into repository verification, contracts/migration, transactional domain, Library/status UX, Series management, Reader, import and release certification. The detailed DTO names beyond explicitly approved examples and SQL constraint snippets are supporting consolidation defaults; review and freeze actual OpenAPI/DDL against the codebase before implementation. Original v4 text was readable through the source document reader but the raw attachment could not be materialized; this specification is a rewritten consolidation, not a byte-for-byte patch. No repository code, migrations, generated contracts or tests were changed or executed in producing this document. No unresolved product decision remains; implementation gates in §20.9 must be verified and tracked in the work plan.
