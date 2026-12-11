import type {
  VocabularyImportConfirmRequest,
  VocabularyImportEntry,
  VocabularyImportPreview,
} from "../../api/client";
import type { Language } from "../../preferences/storage";
import { topicLimit } from "../vocabulary/words";

export const maxRows = 500;
export const maxBytes = 1_000_000;
export const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;
export type ReviewRow = VocabularyImportPreview["rows"][number];

export function parseSource(source: string) {
  if (utf8Bytes(source) > maxBytes) throw new Error("Use at most 1,000,000 UTF-8 bytes.");
  const parsed: unknown = JSON.parse(source);
  if (!Array.isArray(parsed)) throw new Error("The JSON must be an array.");
  if (!parsed.length || parsed.length > maxRows) throw new Error("Include 1 to 500 rows.");

  // Preserve each raw token. Re-serializing the full array could erase duplicate
  // fields in other invalid rows when only one row is being corrected.
  const entries: string[] = [];
  const array = source.trim();
  let start = 1;
  let nested = 0;
  let quoted = false;
  for (let i = 1; i < array.length; i++) {
    const char = array[i];
    if (quoted && char === "\\") i++;
    else if (char === '"') quoted = !quoted;
    else if (!quoted) {
      if (!nested && (char === "," || char === "]")) {
        entries.push(array.slice(start, i).trim());
        start = i + 1;
      } else if (char === "[" || char === "{") nested++;
      else if (char === "]" || char === "}") nested--;
    }
  }
  return entries;
}

export function entryValues(raw: string): Record<string, unknown> {
  const value: unknown = JSON.parse(raw);
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function defaultSelection(rows: ReviewRow[]) {
  return rows.filter((row) => row.selectedByDefault).map((row) => row.rowId);
}

export function selectRow(
  rows: ReviewRow[],
  selection: number[],
  row: ReviewRow,
  checked: boolean,
) {
  if (!checked) return selection.filter((id) => id !== row.rowId);
  if (row.classification === "INVALID") return selection;
  return [
    ...selection.filter((id) => rows[id]?.normalizedWordKey !== row.normalizedWordKey),
    row.rowId,
  ];
}

export function keepReviewSelection(
  previous: VocabularyImportPreview,
  current: VocabularyImportPreview,
  selection: number[],
  editedId?: number,
) {
  const retained = selection.filter((id) => {
    const row = current.rows[id];
    const prior = previous.rows[id];
    return (
      row &&
      row.classification !== "INVALID" &&
      row.normalizedWordKey === prior.normalizedWordKey &&
      row.duplicate?.entry.id === prior.duplicate?.entry.id &&
      row.duplicate?.metadataToken === prior.duplicate?.metadataToken
    );
  });
  if (editedId === undefined) return retained;
  const edited = current.rows[editedId];
  if (
    edited?.selectedByDefault &&
    (selection.includes(editedId) || previous.rows[editedId].classification === "INVALID") &&
    !retained.some((id) => current.rows[id].normalizedWordKey === edited.normalizedWordKey)
  ) {
    retained.push(editedId);
  }
  return retained;
}

export function exceedsTopicLimit(
  preview: VocabularyImportPreview,
  selected: number[],
  topicIds: string[],
  append: boolean,
) {
  return (
    append &&
    topicIds.length > 0 &&
    selected.some((id) => {
      const existing = preview.rows[id]?.duplicate?.entry.topicIds;
      return existing && new Set([...existing, ...topicIds]).size > topicLimit;
    })
  );
}

export function confirmRequest(
  preview: VocabularyImportPreview,
  entries: string[],
  selected: number[],
  topicIds: string[],
  appendToExisting: boolean,
): VocabularyImportConfirmRequest {
  return {
    languageCode: preview.languageCode,
    reviewedCount: preview.total,
    rows: selected.map((rowId) => {
      const { duplicate } = preview.rows[rowId];
      const entry = JSON.parse(entries[rowId]) as VocabularyImportEntry;
      return duplicate
        ? {
            rowId,
            entry,
            expectedAction: "UPDATE",
            expectedId: duplicate.entry.id,
            metadataToken: duplicate.metadataToken,
          }
        : { rowId, entry, expectedAction: "CREATE" };
    }),
    topicIds,
    appendToExisting,
  };
}

const examples: Record<Language, VocabularyImportEntry[]> = {
  "zh-CN": [
    { word: "赋税", reading: "fù shuì", meaning: "Taxes and levies" },
    { word: "财政", reading: "cái zhèng", meaning: "Public finance" },
  ],
  "ko-KR": [
    { word: "도서관", reading: "doseogwan", meaning: "Library" },
    { word: "학교", meaning: "School" },
  ],
};
export const importExample = (language: Language) => JSON.stringify(examples[language], null, 2);
export const importPrompt = (language: Language) =>
  "Convert my vocabulary into a JSON array for TaoTale. Each object needs a nonblank word. " +
  "The optional fields reading, meaning and note must be strings or null. " +
  (language === "zh-CN"
    ? "Use tone-marked Pinyin in reading when known. "
    : "Put the Korean pronunciation in reading when known. ") +
  "Omit unavailable fields. Use null only to clear an existing value. " +
  "Use at most 500 rows and 1,000,000 UTF-8 bytes. Return only JSON, without Markdown fences or extra fields.";
