# TaoTale Reader toolbar

**Technical specification · 18 December 2026 · Proposed V1**

**Scope** — SolidJS Reader, Mandarin and Korean, desktop and tablet. Client-side only.

## 1. What the reader can do

A learner opens a chapter, increases the text size and chooses a more comfortable line spacing. The article updates while the panel stays open. They close the panel and continue listening. On a second pass, they tap the eye to remove vocabulary cues and test recognition. The next chapter opens with the same appearance and visibility.

Two controls live beside the existing chapter actions. **Aa** groups adjustments people tend to make once. **Vocabulary highlights** stays one click away because a learner may switch several times during a single reading session. Neither interaction requires navigating away from the passage.

The product requirements are compact controls, adjustable typography, local persistence and a way to hide Learning and Acquired cues. The V1 proposal below follows the interactive prototype. Section 9 identifies choices still open for review.

## 2. Placement and interaction

Append a subtle vertical divider, **Aa**, then an **eye** after the existing chapter actions. Match their size, spacing and focus treatment. Keep series navigation, metadata and the audio player in their current positions. Reserve no extra space above the article when the panel is closed.

| Control | Interaction | Visible result |
| --- | --- | --- |
| Aa | Click, Enter or Space | Toggle a nonmodal Reading appearance popover. The trigger indicates when it is open. |
| Eye | Click, Enter or Space | Toggle both vocabulary statuses immediately. Open eye means visible. Slashed eye means hidden. |
| − / + | Activate once | Decrease or increase the article body size by 2 px. Show the current value between buttons. |
| Typeface, Weight, Line spacing | Choose an option | Apply it immediately. Keep the panel open for comparison. |
| Reset | Activate once | Restore all four typography defaults in one update. Preserve vocabulary visibility and unrelated preferences. |

### Appearance panel

Use the existing Reader action button and popover conventions. Start with the prototype's 322 px panel width. Align the panel to the action group, below the trigger when space permits. Flip above or shift inward when needed. Constrain height to the viewport and allow internal scrolling. Keep the panel clear of the player where space permits.

Place **Reading appearance** and **Reset** in the header, then the four rows in table order below. Use a stepper for size and single-choice segmented controls for the other rows. The article provides the live preview. Omit Save, Apply, confirmation dialogs and success notifications.

| Row | Values | Default | Implementation |
| --- | --- | --- | --- |
| Text size | 16–36 px inclusive, even values only | 22 px | Disable − at 16 and + at 36. Keep browser zoom available. |
| Typeface | Serif, Sans | Serif | Map the selected category to the article language. |
| Weight | Regular, Bold | Regular | CSS 400 and 700. |
| Line spacing | 1.5, 1.8, 2.1 | 1.8 | Unitless CSS line-height scales with text size. |

Dismiss on a second Aa activation, Escape or an outside pointer action. Dismissal keeps edits. Closing via Escape restores focus to Aa. Outside clicks retain their intended target, so clicking the eye with the panel open takes one click. Close the panel on chapter navigation. Never persist the open state.

## 3. Vocabulary visibility

**Hide** removes visual and automatic lookup cues. Every character stays in the article. This avoids missing text, broken selection, changed offsets and incorrect audio seek targets.

| Reader behavior | Eye open, default | Eye slashed |
| --- | --- | --- |
| Learning | Existing Learning color and dotted underline | Normal surrounding text |
| Acquired | Existing Acquired color and solid underline | Normal surrounding text |
| Automatic vocabulary popup | Follow existing popup preferences | Suppressed, including pending requests |
| Explicit selection, lookup and Add to Vocabulary | Available | Available |
| Copy, segment seeking and keyboard playback controls | Unchanged | Unchanged |
| Active audio segment | Existing highlight | Same highlight |
| Saved status, spelling, meaning and references | Unchanged | Unchanged |

When switching off, close any automatic vocabulary popup, cancel hover timers and ignore late results. Preserve a lookup explicitly requested through selection. While hidden, annotation wrappers must not expose vocabulary-only tooltips, focus stops, status labels or pointer styling. Retain any behavior shared with audio segments. On restoration, allow the next normal interaction to open a popup. Do not reopen a stale popup.

Use a single visibility flag as a gate over existing preferences. For example, automatic popup eligibility is `showVocabulary && existingPopupEnabledFor(status)`. Toggling visibility must never overwrite the user's existing per-status popup choices.

## 4. Client implementation

Use SolidJS and strict TypeScript. Follow the frontend's existing shared controls and feature CSS Modules. The names below describe suggested responsibilities, not mandatory paths. Reuse the existing Reader preference adapter and overlay primitives where available.

| Unit | Owns | Must preserve |
| --- | --- | --- |
| Reader page | Shared preference state and article language | Player instance, active chapter and transcript identity |
| ReaderToolbar | Aa trigger and vocabulary toggle | Existing chapter actions and keyboard order |
| ReadingAppearance | Four controls, reset and dismissal | Live updates without stealing focus on every change |
| Reader preferences adapter | Validation, defaults, storage merge and error handling | Other fields already stored under the Reader key |
| Transcript | Presentation variables and vocabulary visibility attribute | Text nodes, occurrence ranges and segment identifiers |
| Vocabulary popup controller | Eligibility, timers and stale-result guards | Explicit selection and lookup workflow |

### Reactive data flow

1. Read validated preferences once before the Reader's first client render. Keep them in a shared signal or store that survives chapter changes.
2. A control sends a typed update. Normalize it, skip no-op changes, update memory and attempt a single storage write.
3. Bind CSS custom properties and data attributes to the existing transcript container. Keep the controls outside the selectable transcript DOM.
4. Derive automatic popup eligibility from the same state. Keep the matching pipeline dependent on language, source text and linked vocabulary identity.
5. On Reader disposal, remove owned event listeners and pending UI callbacks. Keep saved preferences.

Avoid using typography or visibility as a keyed rendering dependency. Changing a setting must not remount the transcript or player, rerun segmentation, regenerate speech, re-fetch the article or mark it as edited.

### Styling contract

The following selectors illustrate the integration. Reuse the actual annotation attributes and existing semantic tokens. Scope typography to the reading body, keeping titles, metadata, controls, popovers and the player at their normal UI sizes.

```css
.transcript {
  font-size: var(--reader-size, 22px);
  font-weight: var(--reader-weight, 400);
  line-height: var(--reader-leading, 1.8);
  letter-spacing: normal;
}

.transcript:lang(zh)[data-face="serif"] {
  font-family: "Songti SC", SimSun, "Noto Serif CJK SC", serif;
}
.transcript:lang(zh)[data-face="sans"] {
  font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif;
}
.transcript:lang(ko)[data-face="serif"] {
  font-family: Batang, "AppleMyungjo", "Noto Serif CJK KR", serif;
}
.transcript:lang(ko)[data-face="sans"] {
  font-family: "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR", sans-serif;
}

.transcript[data-vocabulary="shown"] [data-status="LEARNING"] {
  color: var(--color-vocabulary-learning);
  text-decoration: underline dotted;
}
.transcript[data-vocabulary="shown"] [data-status="ACQUIRED"] {
  color: var(--color-vocabulary-acquired);
  text-decoration: underline solid;
}
```

Set the transcript's `lang` from the published item's language, such as `zh-CN` or `ko-KR`. Replace any unconditional vocabulary decoration rules with the gated rules above. Keep playback backgrounds and selection styles independent. Check foreground contrast inside an active segment in both themes. Local font availability varies. Verify actual glyphs and both weights on supported systems before adding font assets.

### Reading position and playback

Typography changes can reflow every line. Capture the first visible stable segment and its viewport offset before changing layout. After layout, compensate for the offset difference within the Reader's scroll container. Use a paragraph anchor for text-only items. Skip correction if the user begins scrolling or the chapter changes. When audio follow mode owns scrolling, let it retain the active segment and avoid a second competing scroll adjustment.

A visibility toggle should cause no reflow. Keep the source string, UTF-16 offsets, playback time, paused state, rate and current segment intact. Refresh cached geometry after reflow if the Reader uses it for seeking or popup placement. Never insert display characters or spacing into the source string.

## 5. Persistence contract

Use the existing localStorage key **`taotale.preferences.reader`**. Scope preferences to this browser profile and origin across chapters and articles. Share the typeface category across languages and resolve the actual font stack per language. There is no account synchronization, API change, database migration or article-specific record.

The standalone prototype uses `taotale.prototype.reader.v1` with shorter property names. Keep that sandbox key isolated. The application should use its own existing Reader record.

Proposed shape within the existing record, shown with unrelated fields omitted. Nesting keeps the toolbar schema version separate from any existing Reader schema.

```json
{
  "toolbar": {
    "version": 1,
    "fontSize": 22,
    "fontFamily": "serif",
    "fontWeight": 400,
    "lineHeight": 1.8,
    "showVocabulary": true
  }
}
```

```ts
type ReaderToolbarPreferences = {
  version: 1;
  fontSize: 16 | 18 | 20 | 22 | 24 | 26 | 28 | 30 | 32 | 34 | 36;
  fontFamily: "serif" | "sans";
  fontWeight: 400 | 700;
  lineHeight: 1.5 | 1.8 | 2.1;
  showVocabulary: boolean;
};

const defaults = {
  version: 1,
  fontSize: 22,
  fontFamily: "serif",
  fontWeight: 400,
  lineHeight: 1.8,
  showVocabulary: true,
} as const satisfies ReaderToolbarPreferences;
```

### Validation and recovery

- Inspect the current Reader adapter before wiring storage. If equivalent fields already exist, keep one source of truth and map legacy values explicitly. Preserve current popup preferences.
- Treat parsed JSON as unknown. Require object records, reject arrays and validate each field against its allowed values. Preserve an explicit `false`. Fall back per field for a malformed V1 value.
- For a missing record or missing toolbar, use defaults. Avoid writing defaults merely because the Reader opened. For malformed JSON, keep the Reader usable and recover on the next explicit edit.
- On write, merge only owned fields into the latest valid Reader object. Preserve unknown siblings and compatible toolbar extensions. Route all Reader preference writers through the same adapter so unrelated changes cannot erase the toolbar.
- For an unsupported future toolbar version, leave the record intact and use in-memory defaults until supported. Never silently downgrade the record.
- Catch failures accessing storage, parsing and writing. If saving is unavailable, keep the controls functional in memory and show one unobtrusive status message, “Changes apply to this session only.” Avoid repeated alerts.
- Reset changes only `fontSize`, `fontFamily`, `fontWeight` and `lineHeight`. The eye state survives reset. Never clear the entire Reader key.

## 6. Accessibility and responsive behavior

- Use native buttons with visible keyboard focus. Give Aa the accessible name “Reading appearance”, an accurate expanded state and a relationship to the panel.
- Give the eye a stable accessible name “Vocabulary highlights” and `aria-pressed` reflecting visibility. Use an open or slashed icon plus an action tooltip such as “Hide vocabulary highlights”. Color alone is insufficient.
- Label the stepper buttons “Decrease text size” and “Increase text size”. Expose the numeric value with its unit and announce changes politely. Give each single-choice group a visible name and selected state. Prefer native radio groups styled as segments.
- Keep a natural Tab order. Use arrow keys within radio groups. Prevent global Reader shortcuts from handling keys used by the focused controls. Escape closes the topmost overlay first.
- Match the existing header at desktop widths. At narrow widths, allow the action group to wrap together and keep both Reader controls reachable. Test at 200% browser zoom, maximum type size and with long chapter titles. Preserve access to the last paragraph above the fixed player.
- Respect the current light or dark theme. Avoid animated text resizing and repositioning. Do not change global theme or player settings.

## 7. Verification and acceptance

| ID | Test | Expected outcome |
| --- | --- | --- |
| R01 | Open a chapter with no preferences | 22 px, Serif, Regular, 1.8, cues visible. Only Aa and the eye are added to the action area. |
| R02 | Hold repeated clicks down to 16 and up to 36 | Each activation changes size by 2 px. Limits disable the corresponding button. No overflow. |
| R03 | Choose 26 px, Sans, Bold, 2.1, then close with Escape | All changes are live, remain applied and focus returns to Aa. |
| R04 | Hide cues, reload, change chapters and open another item | All five settings persist. Header, player and application typography stay unchanged. |
| R05 | Reset while cues are hidden | Four defaults return in one update. Cues remain hidden after reload. |
| R06 | Toggle while a vocabulary popup is open or loading | Popup closes. No stale response reopens it. The next explicit lookup still works. |
| R07 | Compare transcript text, occurrence ranges and segment IDs before and after edits | Identical content and identifiers. No segmentation or matching work triggered by appearance edits. |
| R08 | Change settings while playing and again while paused | No restart, unintended seek, rate change or lost highlight. Reading position remains anchored. |
| R09 | Hide cues and select, copy, seek and add a word | Text remains selectable and complete. Explicit actions work. Toggling alone sends no vocabulary writes. |
| R10 | Supply malformed fields, a future version, blocked storage and a quota error | Safe fallback, no crash, no future-version overwrite and usable session controls. |
| R11 | Store unrelated Reader fields, then change and reset typography | Existing popup choices and unrelated values survive both writes. |
| R12 | Use keyboard only, outside clicks, long titles, zoom and tablet widths | Every control is reachable. Focus, dismissal, panel positioning and player clearance work. |
| R13 | Read Mandarin and Korean in light and dark themes | Language-appropriate glyphs, correct weights and readable highlights on active and inactive segments. |
| R14 | Use a 1,500+ UTF-16-unit passage with many annotations during playback | No player remount, unnecessary network request or visible loss of place. Eye toggle produces no layout shift. |

Automate adapter validation and reset behavior with unit tests. Cover control state, focus and pending popup cancellation with component tests. Exercise reload, chapter navigation, selection and playback in browser tests. Manually review font rendering and contrast with real Mandarin and Korean text on supported devices.

## 8. Implementation order

1. Locate existing Reader preference writers, annotation styles, popup triggers, transcript anchors and player ownership. Add tests for preserving current behavior.
2. Extend the typed preference adapter and cover missing, invalid, future and inaccessible storage.
3. Add the two header controls and appearance panel. Wire presentation variables and language-aware font stacks to the transcript.
4. Apply the visibility gate to annotation styling and automatic lookup behavior. Handle pending requests and preserve manual lookup.
5. Verify scroll anchoring, player continuity, keyboard access and responsive behavior. Run the frontend's standard format, lint, type, unit, build and browser checks.

The feature is ready when the acceptance cases pass in the integrated Reader. The standalone prototype demonstrates the controls and local display preferences. Its static audio highlight and sample annotations do not verify live playback, popup behavior or application integration.

## 9. Optional extensions and decision points

Keep these separate from the baseline implementation until selected. Each adds a decision to the reading experience.

| Option | Benefit | Recommended interaction |
| --- | --- | --- |
| Learning only | Reduce familiar-word clutter during study | Add All / Learning only inside Aa. Keep the eye as the master switch. Restore the last filter when the eye reopens. |
| Reading width | Shorten long lines without changing glyph size | Offer Narrow / Standard / Wide inside Aa. Constrain only the article body, center it and cap it at available width. Evaluate with real passages first. |
| Kaiti for Mandarin | Provide a more handwritten character form | Offer only where a reliable Chinese font is available. Keep Korean choices independent. |
| Independent language preferences | Let a learner choose different sizes or faces in Mandarin and Korean | Introduce per-language overrides only if switching languages repeatedly requires readjustment. |
| Paragraph or character spacing | Help readers who find the text dense | Test separately. Use CSS and preserve source characters and punctuation. |
| Focus mode or full-screen reading | Reduce surrounding distractions | Evaluate separately with playback following, manual scrolling and a clear exit action. |

If the Learning-only extension is adopted, persist a separate `vocabularyFilter` value of `all` or `learning`. Derive the three visible outcomes from that filter and `showVocabulary`. This keeps restoring cues predictable without cycling through three modes on every click.

Defer background presets and custom font uploads. The existing theme covers basic contrast, and uploaded fonts introduce asset handling outside the local preference model.

## 10. Project references

- [Frontend conventions and verification](https://github.com/ronmilich/taotale/blob/master/frontend/README.md)
- [Frontend theme tokens](https://github.com/ronmilich/taotale/blob/master/frontend/src/styles/global.css)
- TaoTale project documents 03 (client preferences), 06 (segmentation and audio), 08 (design system), 09 (UI states) and 12 (quality and acceptance).
- [Interactive Reader prototype](https://chatgpt.com/library?file_id=libfile_bb2dc6a3183881918d030016fc57e7a9&account_id=personal)
