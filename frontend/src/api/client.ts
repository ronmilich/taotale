import type { components, operations, paths } from "./schema";

export type LearningLanguage = components["schemas"]["LearningLanguage"];
export type Item = components["schemas"]["Item"];
export type ReadingStatus = components["schemas"]["ReadingStatus"];
export type ReadingStatusChange = components["schemas"]["SetReadingStatus"];
export type ItemCreate = components["schemas"]["ItemCreate"];
export type DirectPublication = components["schemas"]["DirectPublication"];
export type ItemPatch = components["schemas"]["ItemPatch"];
export type ItemPage = components["schemas"]["ItemPage"];
export type LibraryPage = JSONResult<operations["listLibrary"]>;
export type LibraryItemSummary = components["schemas"]["LibraryItemSummary"];
export type SeriesSummary = components["schemas"]["LibrarySeriesSummary"];
export type SeriesDetails = components["schemas"]["LibrarySeriesDetails"];
export type Chapter = SeriesDetails["chapters"][number];
export type SeriesPage = components["schemas"]["SeriesPage"];
export type Destination = SeriesPage["series"][number];
export type SeriesMetadata = components["schemas"]["SeriesMetadataCreate"];
type SeriesMutation = components["schemas"]["SeriesMutationResult"];
export type WorkingRevision = components["schemas"]["WorkingRevision"];
type RevisionPatch = operations["patchRevision"]["requestBody"]["content"]["application/json"];
type RevisionPublication =
  operations["publishRevision"]["requestBody"]["content"]["application/json"];
export type Voice = components["schemas"]["TTSVoice"];
export type Topic = components["schemas"]["Topic"];
export type PracticeConfig = components["schemas"]["PracticeConfig"];
export type PracticeFilters = components["schemas"]["PracticeFilters"];
export type PracticeStart = components["schemas"]["PracticeStart"];
export type SessionMutation = components["schemas"]["PracticeMutationResult"];
export type PracticeSession = components["schemas"]["PracticeSession"];
export type PracticeSessionSummary = components["schemas"]["PracticeSessionSummary"];
export type PracticeRating = components["schemas"]["PracticeRating"];
export type PracticeResults = components["schemas"]["PracticeResults"];
export type VocabularyEntry = components["schemas"]["VocabularyEntry"];
export type VocabularyDetail = components["schemas"]["VocabularyDetail"];
export type VocabularyStatus = components["schemas"]["VocabularyStatus"];
export type VocabularyPage = components["schemas"]["VocabularyPage"];
export type VocabularyStats = components["schemas"]["VocabularyStats"];
export type ItemVocabulary = components["schemas"]["ItemVocabulary"];
export type ItemVocabularyEntry = ItemVocabulary["items"][number];
export type VocabularyAnnotation = components["schemas"]["VocabularyAnnotation"];
export type VocabularyCreate = components["schemas"]["VocabularyCreate"];
export type VocabularyPatch = components["schemas"]["VocabularyPatch"];
export type VocabularyBulk = components["schemas"]["VocabularyBulk"];
export type VocabularyImportPreview = components["schemas"]["VocabularyImportPreview"];
export type VocabularyImportEntry = components["schemas"]["VocabularyImportEntry"];
export type VocabularyImportConfirmRequest =
  components["schemas"]["VocabularyImportConfirmRequest"];
export type VocabularyImportResult = components["schemas"]["VocabularyImportResult"];
export type LibraryImportResult = components["schemas"]["LibraryImportResult"];
export type LibraryImport = components["schemas"]["LibraryImport"];
type TopicCreate = operations["createTopic"]["requestBody"]["content"]["application/json"];
type TopicPatch = operations["patchTopic"]["requestBody"]["content"]["application/json"];
export type PreviewInput = components["schemas"]["PreviewInput"];
export type PreviewStatus = components["schemas"]["PreviewStatus"];
export type DraftGeneration = JSONResult<operations["getDraftGeneration"]>;
type ErrorEnvelope = components["schemas"]["ErrorEnvelope"];
type JSONResult<Operation> = Operation extends {
  responses: { 200: { content: { "application/json": infer Payload } } };
}
  ? Payload
  : never;
type GetPath = {
  [P in keyof paths]: [JSONResult<paths[P]["get"]>] extends [never] ? never : P;
}[keyof paths];
type Result<P extends GetPath> = JSONResult<paths[P]["get"]>;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId: string | null,
    public readonly details?: ErrorEnvelope["error"]["details"],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiGet<P extends GetPath>(path: P, signal?: AbortSignal): Promise<Result<P>> {
  return readJSON(path, signal);
}

export function getItem(id: string, signal?: AbortSignal): Promise<Item> {
  return readJSON(itemPath(id), signal);
}

export function practiceSummary(
  languageCode: PracticeConfig["languageCode"],
  direction: PracticeConfig["direction"],
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ languageCode, direction });
  return readJSON<components["schemas"]["PracticeSummary"]>(`/practice/summary?${query}`, signal);
}

export function practicePreview(
  config: components["schemas"]["PracticeCustomConfig"],
  signal: AbortSignal,
) {
  return writeJSON<components["schemas"]["PracticePreview"]>(
    "/practice/preview",
    "POST",
    config,
    signal,
  );
}

function sessionPath(id: string) {
  return `/practice/sessions/${encodeURIComponent(id)}`;
}

export function getPracticeSession(id: string, signal: AbortSignal, mutationKey?: string) {
  const query = mutationKey ? "?" + new URLSearchParams({ mutationKey }) : "";
  return readJSON<PracticeSession>(sessionPath(id) + query, signal);
}

export function getPracticeResults(id: string, signal: AbortSignal, cursor?: string) {
  const query = cursor ? "?" + new URLSearchParams({ cursor, limit: "100" }) : "";
  return readJSON<PracticeResults>(sessionPath(id) + "/results" + query, signal);
}

export function startPractice(body: PracticeStart, key: string) {
  return keyedPost<SessionMutation>("/practice/sessions", body, key, AbortSignal.timeout(15_000));
}

export type PracticeChange = {
  id: string;
  key: string;
} & (
  | {
      action: "resume" | "end" | "pause" | "close-results";
      body: components["schemas"]["PracticeCommand"];
    }
  | { action: "takeover"; body: components["schemas"]["PracticeTakeover"] }
  | { action: "reveal" | "undo"; body: components["schemas"]["PracticeAttemptCommand"] }
  | { action: "rate"; body: components["schemas"]["PracticeRate"] }
);

export function changePracticeSession({ id, action, body, key }: PracticeChange) {
  return keyedPost<SessionMutation>(
    `${sessionPath(id)}/${action}`,
    body,
    key,
    AbortSignal.timeout(15_000),
  );
}

export const libraryPageSize = 8;

export function listLibrary(
  language: LearningLanguage["code"],
  page: number,
  signal: AbortSignal,
  filters: URLSearchParams,
) {
  const query = new URLSearchParams({
    languageCode: language,
    page: String(page),
    pageSize: String(libraryPageSize),
  });
  filters.forEach((value, key) => query.set(key, value));
  return readJSON<LibraryPage>(`/library?${query}`, signal);
}

export function getSeries(id: string, signal: AbortSignal) {
  return readJSON<SeriesDetails>(`/series/${encodeURIComponent(id)}`, signal);
}

export function listSeries(
  languageCode: Destination["languageCode"],
  page: number,
  q: string,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ languageCode, page: String(page), q });
  return readJSON<SeriesPage>(`/series?${query}`, signal);
}

export function createSeries(body: SeriesMetadata) {
  return writeJSON<SeriesSummary>("/series", "POST", body, AbortSignal.timeout(15_000));
}

export function updateSeries(id: string, body: components["schemas"]["SeriesMetadataPatch"]) {
  return writeJSON<SeriesSummary>(
    `/series/${encodeURIComponent(id)}`,
    "PATCH",
    body,
    AbortSignal.timeout(15_000),
  );
}

export function deleteSeries(series: SeriesSummary) {
  return requestJSON<void>(
    `/series/${encodeURIComponent(series.id)}?expectedVersion=${series.version}`,
    {
      method: "DELETE",
      signal: AbortSignal.timeout(15_000),
    },
  );
}

export function appendChapters(id: string, body: components["schemas"]["AddSeriesItems"]) {
  return writeJSON<SeriesMutation>(
    `/series/${encodeURIComponent(id)}/items`,
    "POST",
    body,
    AbortSignal.timeout(15_000),
  );
}

export function reorderChapters(id: string, body: components["schemas"]["ReorderSeriesItems"]) {
  return writeJSON<SeriesMutation>(
    `/series/${encodeURIComponent(id)}/order`,
    "PUT",
    body,
    AbortSignal.timeout(15_000),
  );
}

export function setItemSeries(id: string, body: components["schemas"]["SetItemSeries"]) {
  return writeJSON<SeriesMutation>(
    itemPath(id) + "/series",
    "PUT",
    body,
    AbortSignal.timeout(15_000),
  );
}

export function setSeriesFavorite(id: string, isFavorite: boolean) {
  return writeJSON<JSONResult<operations["setSeriesFavorite"]>>(
    `/series/${encodeURIComponent(id)}/favorite`,
    "PUT",
    { isFavorite },
    AbortSignal.timeout(15_000),
  );
}

export function listItems(
  language: LearningLanguage["code"],
  page: number,
  signal: AbortSignal,
  filters: URLSearchParams,
) {
  const query = new URLSearchParams({
    languageCode: language,
    page: String(page),
    pageSize: String(libraryPageSize),
  });
  filters.forEach((value, key) => query.set(key, value));
  return readJSON<ItemPage>(`/items?${query}`, signal);
}

export function createTopic(topic: TopicCreate) {
  return writeJSON<Topic>("/topics", "POST", topic);
}

export function patchTopic(id: string, topic: TopicPatch) {
  return writeJSON<Topic>(`/topics/${encodeURIComponent(id)}`, "PATCH", topic);
}

export function deleteTopic(id: string) {
  return requestJSON<void>(`/topics/${encodeURIComponent(id)}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(15_000),
  });
}

export function listVocabulary(
  language: LearningLanguage["code"],
  page: number,
  filters: URLSearchParams,
  signal: AbortSignal,
) {
  const query = new URLSearchParams(filters);
  query.set("languageCode", language);
  query.set("page", String(page));
  return readJSON<VocabularyPage>(`/vocabulary?${query}`, signal);
}

export function getVocabularyStats(language: LearningLanguage["code"], signal: AbortSignal) {
  return readJSON<VocabularyStats>(`/vocabulary/stats?languageCode=${language}`, signal);
}

export function lookupVocabulary(
  language: LearningLanguage["code"],
  word: string,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ languageCode: language, word });
  return readJSON<JSONResult<operations["lookupVocabulary"]>>(
    `/vocabulary/lookup?${query}`,
    signal,
  );
}

export function getItemVocabulary(id: string, signal: AbortSignal) {
  return readJSON<ItemVocabulary>(`${itemPath(id)}/vocabulary`, signal);
}

export function syncItemVocabulary(id: string) {
  return requestJSON<JSONResult<operations["syncItemVocabulary"]>>(
    `${itemPath(id)}/vocabulary/sync`,
    { method: "POST", signal: AbortSignal.timeout(15_000) },
  );
}

export function getVocabulary(id: string, signal: AbortSignal) {
  return readJSON<VocabularyDetail>(vocabularyPath(id), signal);
}

export function createVocabulary(body: VocabularyCreate) {
  return writeJSON<VocabularyDetail>("/vocabulary", "POST", body, AbortSignal.timeout(15_000));
}

export function patchVocabulary(id: string, body: VocabularyPatch) {
  return writeJSON<VocabularyDetail>(
    vocabularyPath(id),
    "PATCH",
    body,
    AbortSignal.timeout(15_000),
  );
}

export function deleteVocabulary(id: string) {
  return requestJSON<void>(vocabularyPath(id), {
    method: "DELETE",
    signal: AbortSignal.timeout(15_000),
  });
}

export function linkVocabularyReference(id: string, itemId: string) {
  return writeJSON<components["schemas"]["VocabularyReference"]>(
    `${vocabularyPath(id)}/references`,
    "POST",
    { itemId },
    AbortSignal.timeout(15_000),
  );
}

export function bulkVocabulary(body: VocabularyBulk) {
  return writeJSON<JSONResult<operations["bulkVocabulary"]>>(
    "/vocabulary/bulk",
    "POST",
    body,
    AbortSignal.timeout(15_000),
  );
}

export function previewVocabularyImport(
  language: LearningLanguage["code"],
  entriesJSON: string,
  signal: AbortSignal,
) {
  return requestJSON<VocabularyImportPreview>("/import/vocabulary/preview", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: `{"languageCode":${JSON.stringify(language)},"entries":${entriesJSON}}`,
    signal,
  });
}

function vocabularyPath(id: string) {
  return `/vocabulary/${encodeURIComponent(id)}`;
}

export function importLibrary(body: string, key: string, signal: AbortSignal) {
  return sendImport<LibraryImportResult>("/import/library", body, key, signal);
}

export function confirmVocabularyImport(body: string, key: string, signal: AbortSignal) {
  return sendImport<VocabularyImportResult>("/import/vocabulary/confirm", body, key, signal);
}

function sendImport<T>(path: string, body: string, key: string, signal: AbortSignal) {
  return requestJSON<T>(path, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body,
    signal,
  });
}

export function retryVocabularyImportSync(importId: string, signal: AbortSignal) {
  return requestJSON<VocabularyImportResult>(
    `/import/vocabulary/${encodeURIComponent(importId)}/sync/retry`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
      signal,
    },
  );
}

export function listVoices(language: LearningLanguage["code"], signal: AbortSignal) {
  return readJSON<Result<"/tts/voices">>(`/tts/voices?languageCode=${language}`, signal);
}

type GenerationReceipt = { generationId: string };

export function generateDraft(id: string, version: number, key: string, signal: AbortSignal) {
  return postGeneration(
    `${itemPath(id)}/audio/generate`,
    { expectedVersion: version },
    key,
    signal,
  );
}

export function generatePreview(input: PreviewInput, key: string, signal: AbortSignal) {
  return postGeneration("/tts/previews", input, key, signal);
}

export function getDraftGeneration(itemId: string, id: string, signal: AbortSignal) {
  return readJSON<DraftGeneration>(
    `${itemPath(itemId)}/audio/generations/${encodeURIComponent(id)}`,
    signal,
  );
}

export function getPreview(id: string, signal: AbortSignal) {
  return readJSON<PreviewStatus>(previewPath(id), signal);
}

export function draftAudioURLs(itemId: string, assetId: string) {
  return pinnedAudioURLs(itemPath(itemId), assetId);
}

function pinnedAudioURLs(target: string, assetId: string) {
  const path = `/api/v1${target}/audio`;
  const pin = `?audioAssetId=${encodeURIComponent(assetId)}`;
  return { src: path + pin, download: path + "/download" + pin };
}

export async function downloadItemAudio(itemId: string, assetId: string) {
  const signal = AbortSignal.timeout(15_000);
  const response = await fetch(draftAudioURLs(itemId, assetId).download, { signal });
  if (!response.ok) throw await responseError(response, signal);
  if (response.headers.get("Content-Type") !== "audio/mpeg") {
    throw new Error("TaoTale returned an invalid recording.");
  }
  return response.blob();
}

export function previewAudioURLs(id: string) {
  const src = `/api/v1${previewPath(id)}/audio`;
  return { src, download: src + "/download" };
}

export function createItem(item: ItemCreate): Promise<Item> {
  return writeItem("/items", "POST", item, AbortSignal.timeout(15_000));
}

export function patchItem(id: string, patch: ItemPatch, signal?: AbortSignal): Promise<Item> {
  return writeItem(itemPath(id), "PATCH", patch, signal);
}

export function deleteItem(id: string, parent?: LibraryItemSummary["series"]) {
  const query = parent
    ? "?" +
      new URLSearchParams({
        expectedSeriesId: parent.id,
        expectedSeriesVersion: String(parent.version),
      })
    : "";
  return requestJSON<void>(itemPath(id) + query, {
    method: "DELETE",
    signal: AbortSignal.timeout(15_000),
  });
}

type CoverUpload = operations["uploadCoverImage"]["responses"][201]["content"]["application/json"];

export function uploadCover(
  file: File,
  contentType: CoverUpload["contentType"],
  signal: AbortSignal,
) {
  return requestJSON<CoverUpload>("/storage/images", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": contentType },
    body: file,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
}

export function coverURL(id: string) {
  return `/api/v1/storage/images/${encodeURIComponent(id)}`;
}

export function setItemReadingStatus(id: string, change: ReadingStatusChange) {
  return writeJSON<JSONResult<operations["setItemReadingStatus"]>>(
    `${itemPath(id)}/reading-status`,
    "PUT",
    change,
    AbortSignal.timeout(15_000),
  );
}

type FavoriteReceipt = JSONResult<operations["setItemFavorite"]>;

export function setItemFavorite(id: string, isFavorite: boolean) {
  return requestJSON<FavoriteReceipt>(`${itemPath(id)}/favorite`, {
    method: "PUT",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ isFavorite }),
    signal: AbortSignal.timeout(15_000),
  });
}

type PublicationReceipt = JSONResult<operations["publishDraft"]>;

export function publishDraft(id: string, expectedVersion: number, audioAssetId: string) {
  return requestJSON<PublicationReceipt>(`${itemPath(id)}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expectedVersion, audioAssetId }),
    signal: AbortSignal.timeout(15_000),
  });
}

export function publishPreview(body: DirectPublication, key: string) {
  return requestJSON<PublicationReceipt>("/items/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
}

export function openRevision(itemId: string, signal: AbortSignal) {
  return requestJSON<WorkingRevision>(`${itemPath(itemId)}/revisions`, {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
}

export function getRevision(itemId: string, revisionId: string, signal?: AbortSignal) {
  return readJSON<WorkingRevision>(revisionPath(itemId, revisionId), signal);
}

export function patchRevision(itemId: string, revisionId: string, body: RevisionPatch) {
  return writeJSON<WorkingRevision>(
    revisionPath(itemId, revisionId),
    "PATCH",
    body,
    AbortSignal.timeout(15_000),
  );
}

export function discardRevision(itemId: string, revisionId: string, version: number) {
  return requestJSON<void>(`${revisionPath(itemId, revisionId)}?expectedVersion=${version}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(15_000),
  });
}

export function generateRevision(
  itemId: string,
  revisionId: string,
  version: number,
  key: string,
  signal: AbortSignal,
) {
  return postGeneration(
    `${revisionPath(itemId, revisionId)}/audio/generate`,
    { expectedVersion: version },
    key,
    signal,
  );
}

export function revisionAudioURLs(itemId: string, revisionId: string, assetId: string) {
  return pinnedAudioURLs(revisionPath(itemId, revisionId), assetId);
}

export function publishRevision(itemId: string, revisionId: string, body: RevisionPublication) {
  return writeJSON<PublicationReceipt>(
    `${revisionPath(itemId, revisionId)}/publish`,
    "POST",
    body,
    AbortSignal.timeout(15_000),
  );
}

function revisionPath(itemId: string, revisionId: string) {
  return `${itemPath(itemId)}/revisions/${encodeURIComponent(revisionId)}`;
}

function itemPath(id: string) {
  return `/items/${encodeURIComponent(id)}`;
}

function previewPath(id: string) {
  return `/tts/previews/${encodeURIComponent(id)}`;
}

function readJSON<T>(path: string, signal?: AbortSignal) {
  return requestJSON<T>(path, { headers: { Accept: "application/json" }, signal });
}

function postGeneration(
  path: string,
  body: PreviewInput | { expectedVersion: number },
  key: string,
  signal: AbortSignal,
) {
  return keyedPost<GenerationReceipt>(path, body, key, signal);
}

function keyedPost<T>(path: string, body: object, key: string, signal: AbortSignal) {
  return requestJSON<T>(path, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
    signal,
  });
}

function writeItem(
  path: string,
  method: "POST" | "PATCH",
  body: ItemCreate | ItemPatch,
  signal?: AbortSignal,
) {
  return writeJSON<Item>(path, method, body, signal);
}

function writeJSON<T>(
  path: string,
  method: "POST" | "PATCH" | "PUT",
  body: object,
  signal?: AbortSignal,
) {
  return requestJSON<T>(path, {
    method,
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

async function requestJSON<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, init);
  if (response.status === 204) return undefined as T;
  if (!response.ok) throw await responseError(response, init.signal);
  try {
    return (await response.json()) as T;
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(
      response.status,
      "INVALID_RESPONSE",
      "TaoTale returned unreadable data.",
      response.headers.get("X-Request-Id"),
    );
  }
}

async function responseError(response: Response, signal?: AbortSignal | null) {
  let envelope: ErrorEnvelope | null = null;
  try {
    envelope = (await response.json()) as ErrorEnvelope;
  } catch (error) {
    if (signal?.aborted) throw error;
    // The proxy can return an error without a JSON body.
  }
  const error = envelope?.error;
  return new ApiError(
    response.status,
    error?.code ?? "REQUEST_FAILED",
    error?.message ?? "TaoTale could not complete the request.",
    response.headers.get("X-Request-Id") ?? error?.requestId ?? null,
    error?.details,
  );
}
