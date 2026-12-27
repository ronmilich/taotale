import {
  useBeforeLeave,
  useLocation,
  useNavigate,
  type BeforeLeaveEventArgs,
} from "@solidjs/router";
import { Title } from "@solidjs/meta";
import { ArrowLeft, CircleCheck, CircleDot, LoaderCircle, Send } from "@lucide/solid";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  createStore,
  isPending,
  onCleanup,
  untrack,
  until,
} from "solid-js";
import {
  ApiError,
  coverURL,
  createItem,
  getItem,
  getSeries,
  type SeriesSummary,
  patchItem,
  type Item,
  type Topic,
} from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import { usePreferences } from "../../preferences/Preferences";
import { useLibraryReturn } from "../library/return";
import EditorMembership from "../series/EditorMembership";
import { useTopics } from "../topics/TopicsProvider";
import AudioPanel from "./AudioPanel";
import CoverPicker from "./CoverPicker";
import {
  difficulties,
  draftFields,
  draftFieldChanged,
  draftPatch,
  editableFields,
  emptyDraft,
  metadataFields,
  metadataPatch,
  rebaseDraft,
  textFields,
  textLength,
  textLimits,
  type DraftFields,
} from "./draft";
import { DraftForm } from "./DraftForm";
import styles from "./DraftEditor.module.css";
import { useDraftAudio } from "./useDraftAudio";
import { usePublication } from "./usePublication";

const invalidAddress = Symbol("invalid draft address");
const draftUUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function draftIdFrom(search: string) {
  const ids = new URLSearchParams(search).getAll("draftId");
  if (ids.length === 0) return null;
  return ids.length === 1 && draftUUID.test(ids[0]) ? ids[0].toLowerCase() : invalidAddress;
}

function seriesIdFrom(search: string) {
  const query = new URLSearchParams(search);
  const ids = query.getAll("seriesId");
  if (!ids.length) return null;
  if (query.has("draftId") || ids.length !== 1 || !draftUUID.test(ids[0])) return invalidAddress;
  return ids[0].toLowerCase();
}

type Conflict =
  | { phase: "unreviewed" | "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; latest: Item };

function readError(error: unknown, subject: string) {
  if (error instanceof ApiError && error.code === "ITEM_NOT_FOUND")
    return `This ${subject} was not found.`;
  return `Could not load this ${subject}. Try again.`;
}

export default function DraftEditor(props: { publishedId?: string }) {
  const location = useLocation();
  const libraryReturn = useLibraryReturn();
  const navigate = useNavigate();
  const preferences = usePreferences();
  const topics = useTopics();
  const metadata = () => props.publishedId !== undefined;
  const subject = () => (metadata() ? "article" : "draft");
  const fields = () => (metadata() ? metadataFields : editableFields);
  const expectedStatus = () => (metadata() ? "published" : "draft");
  const seriesId = createMemo(() => (metadata() ? null : seriesIdFrom(location.search)));
  const [standalone, setStandalone] = createSignal(false);
  const [parentFailed, setParentFailed] = createSignal(false);
  const requestedId = createMemo(() => {
    const publishedId = props.publishedId;
    if (publishedId === undefined) return draftIdFrom(location.search);
    return draftUUID.test(publishedId) ? publishedId.toLowerCase() : invalidAddress;
  });
  const [saving, setSaving] = createSignal(false);
  const [savedThisSession, setSavedThisSession] = createSignal(false);
  const [coverUploading, setCoverUploading] = createSignal(false);
  const [showValidation, setShowValidation] = createSignal(false);
  const [saveError, setSaveError] = createSignal("");
  const [conflict, setConflict] = createSignal<Conflict | null>(null);
  const [leaveRequest, setLeaveRequest] = createSignal<BeforeLeaveEventArgs>();
  let locallyCreated: Item | undefined;
  let canonicalPath: string | undefined;
  let reviewRequest: AbortController | undefined;
  let leaveDialog!: HTMLDialogElement;

  type DraftLoad =
    | { id: string; item: Item }
    | { id: null; item: null; defaults: DraftFields; parent?: SeriesSummary }
    | { id: ReturnType<typeof requestedId>; message: string; retry?: boolean };
  const loaded = createMemo<DraftLoad | undefined>(
    () => {
      const id = requestedId();
      const parentId = seriesId();
      if (parentId === invalidAddress) return { id, message: "This chapter link is invalid." };
      if (id === invalidAddress) return { id, message: `This ${subject()} link is invalid.` };
      if (id === null) {
        if (parentId) {
          return getSeries(parentId, requestSignal(15000)).then(
            ({ series }) => ({
              id,
              item: null,
              defaults: emptyDraft(series.languageCode),
              parent: series,
            }),
            (error: unknown) => ({
              id,
              message:
                error instanceof ApiError && error.status === 404
                  ? "This Series no longer exists."
                  : "Could not load this Series.",
              retry: true,
            }),
          );
        }
        // Use the active language when starting a new draft, then keep that draft's language.
        return { id, item: null, defaults: emptyDraft(untrack(preferences.language)) };
      }
      if (locallyCreated?.id === id) return { id, item: locallyCreated };
      const status = expectedStatus();
      const name = subject();
      return getItem(id, requestSignal()).then(
        (item) =>
          item.status === status
            ? { id, item }
            : {
                id,
                message:
                  status === "published"
                    ? "This article is a draft."
                    : "This article is already published.",
              },
        (error: unknown) => ({ id, message: readError(error, name), retry: true }),
      );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  const current = createMemo(() => {
    const result = loaded();
    return result?.id === requestedId() ? result : undefined;
  });
  const parent = createMemo(() => {
    const result = current();
    return !standalone() && result && "parent" in result ? result.parent : undefined;
  });
  function parentError(error: ApiError) {
    if (parent() && ["SERIES_NOT_FOUND", "MEMBERSHIP_CONFLICT"].includes(error.code))
      setParentFailed(true);
  }
  const [draft, setDraft] = createStore<{
    item: Item | null;
    baseline: DraftFields;
    values: DraftFields;
  }>(
    () => {
      const result = loaded();
      if (result && "item" in result) {
        const baseline = result.item ? draftFields(result.item) : result.defaults;
        return { item: result.item, baseline, values: { ...baseline } };
      }
    },
    { item: null as Item | null, baseline: emptyDraft(""), values: emptyDraft("") },
  );

  const synthesisInputsChanged = createMemo(
    () =>
      !metadata() &&
      (draft.values.languageCode !== draft.baseline.languageCode ||
        draft.values.sourceText !== draft.baseline.sourceText ||
        draft.values.voiceId !== draft.baseline.voiceId ||
        draft.values.speakingRate !== draft.baseline.speakingRate),
  );
  const dirty = createMemo(
    () =>
      synthesisInputsChanged() ||
      fields().some(({ id }) => draftFieldChanged(id, draft.values, draft.baseline)),
  );
  const errors = createMemo(() => {
    const result: Partial<Record<keyof DraftFields, string>> = {};
    if (
      !metadata() &&
      !draft.item &&
      !preferences.languages()?.some((entry) => entry.code === draft.values.languageCode)
    ) {
      result.languageCode = preferences.languageError()
        ? "Item languages are unavailable."
        : "Choose an enabled language.";
    }
    for (const name of textFields) {
      if (metadata() && (name === "sourceText" || draft.values[name] === draft.baseline[name]))
        continue;
      const value = draft.values[name];
      if (textLength(name, value) > textLimits[name]) {
        result[name] =
          name === "sourceText"
            ? "Use at most 1500 UTF-16 units."
            : `Use at most ${textLimits[name]} characters.`;
      } else if (value.includes("\0") || !value.isWellFormed()) {
        result[name] = "Remove unsupported characters.";
      }
    }
    if (metadata() && draft.values.title !== draft.baseline.title && !draft.values.title.trim()) {
      result.title = "Enter a title for this article.";
    }
    return result;
  });
  const shownErrors = createMemo(() => ({
    ...errors(),
    languageCode: showValidation() ? errors().languageCode : undefined,
  }));
  const audio = useDraftAudio({
    enabled: () => !metadata(),
    item: () => draft.item,
    values: () => draft.values,
    synthesisChanged: synthesisInputsChanged,
    editingBlocked: (): boolean => saving() || Boolean(conflict()) || publication.locked(),
    setSpeech(voiceId, speakingRate) {
      setDraft((state) => {
        state.values.voiceId = voiceId;
        state.values.speakingRate = speakingRate;
      });
    },
  });
  const publication = usePublication({
    audio,
    seriesId: () => parent()?.id,
    parentError,
    item: () => draft.item,
    values: () => draft.values,
    baseline: () => draft.baseline,
    dirty,
    synthesisChanged: synthesisInputsChanged,
    invalid: () => Object.keys(errors()).length > 0,
    saving,
    coverUploading,
    conflict: () => Boolean(conflict()),
    saved: confirmDraft,
    review: () => setConflict({ phase: "unreviewed" }),
    openReader(id) {
      canonicalPath = `/items/${encodeURIComponent(id)}`;
      navigate(canonicalPath, { replace: true, state: location.state });
      canonicalPath = undefined;
    },
  });

  function setField<K extends keyof DraftFields>(name: K, value: DraftFields[K]) {
    if (metadata() && !metadataFields.some(({ id }) => id === name)) return;
    setDraft((state) => {
      state.values[name] = value;
      if (name === "languageCode") {
        state.values.voiceId = null;
        state.values.speakingRate = null;
      }
    });
  }

  function confirmDraft(item: Item | null, values?: DraftFields) {
    const baseline = item ? draftFields(item) : emptyDraft(preferences.language());
    setDraft((state) => {
      state.item = item;
      Object.assign(state.baseline, baseline);
      Object.assign(state.values, values ?? baseline);
    });
    setShowValidation(false);
    setSaveError("");
    setConflict(null);
  }

  createEffect(
    () => [requestedId(), seriesId()] as const,
    ([id]) => {
      setStandalone(false);
      setParentFailed(false);
      if (id === locallyCreated?.id) return;
      reviewRequest?.abort();
      setCoverUploading(false);
      setSavedThisSession(false);
      setShowValidation(false);
      setSaveError("");
      setConflict(null);
      audio.reset();
      publication.clearMessage();
    },
  );
  const lifetime = new AbortController();
  onCleanup(() => {
    lifetime.abort();
    reviewRequest?.abort();
  });

  async function save() {
    if (saving() || coverUploading() || conflict() || audio.submitting() || publication.locked())
      return false;
    const invalidField = Object.keys(errors())[0];
    if (invalidField) {
      setShowValidation(true);
      document.getElementById(`draft-${invalidField}`)?.focus();
      return false;
    }
    const item = draft.item;
    if (item && !dirty()) return true;
    const values = { ...draft.values };
    const languageCode = values.languageCode;
    if (languageCode === "") return false;
    const speech = audio.inputs();
    const previewGenerationId = item ? undefined : audio.claimablePreview();
    setSaveError("");
    setSaving(true);

    let saved: Item | undefined;
    try {
      saved = item
        ? await patchItem(
            item.id,
            metadata()
              ? metadataPatch(values, draft.baseline, item.version)
              : draftPatch(values, draft.baseline, item.version),
            AbortSignal.timeout(15_000),
          )
        : await createItem({
            languageCode,
            seriesId: parent()?.id,
            title: values.title || null,
            sourceText: values.sourceText,
            description: values.description || null,
            notes: values.notes || null,
            difficulty: values.difficulty || null,
            topicIds: values.topicIds,
            coverImageId: values.coverImageId,
            voiceId: speech?.voiceId ?? values.voiceId,
            speakingRate: speech?.speakingRate ?? values.speakingRate,
            previewGenerationId,
          });
      if (lifetime.signal.aborted) return false;
      confirmDraft(saved);
      setSavedThisSession(true);
      if (!item) {
        audio.reset();
        locallyCreated = saved;
        const id = saved.id;
        canonicalPath = `/create?draftId=${encodeURIComponent(id)}`;
        navigate(canonicalPath, { replace: true, scroll: false, state: location.state });
        canonicalPath = undefined;
        await until(() => requestedId() === id, { timeout: 15_000, signal: lifetime.signal });
      }
      return true;
    } catch (error) {
      if (lifetime.signal.aborted) return false;
      if (saved) {
        setSaveError("The draft was saved. Reopen it from the Library to update the address.");
        return false;
      }
      if (!item && error instanceof ApiError) parentError(error);
      if (error instanceof ApiError && error.code === "VERSION_CONFLICT") {
        setConflict({ phase: "unreviewed" });
      } else if (
        previewGenerationId &&
        error instanceof ApiError &&
        ["PREVIEW_NOT_FOUND", "PREVIEW_MISMATCH", "AUDIO_UNAVAILABLE"].includes(error.code)
      ) {
        audio.releasePreview();
        setSaveError("This preview is unavailable. Choose Save Draft again to save your text.");
      } else {
        setSaveError(
          error instanceof ApiError
            ? error.message
            : metadata()
              ? "Could not confirm the changes were saved. Your edits are still here."
              : "Could not confirm the draft was saved. Your edits are still here.",
        );
      }
      return false;
    } finally {
      canonicalPath = undefined;
      locallyCreated = undefined;
      if (!lifetime.signal.aborted) setSaving(false);
    }
  }

  async function reviewLatest() {
    const item = draft.item;
    if (!item || conflict()?.phase === "loading") return;
    const controller = new AbortController();
    reviewRequest?.abort();
    reviewRequest = controller;
    setConflict({ phase: "loading" });
    try {
      const latest = await getItem(item.id, controller.signal);
      if (controller.signal.aborted) return;
      if (latest.status !== expectedStatus()) {
        setConflict({
          phase: "error",
          message: metadata() ? "This article is a draft." : "This article is already published.",
        });
        return;
      }
      setConflict({ phase: "ready", latest });
    } catch (error) {
      if (!controller.signal.aborted) {
        setConflict({ phase: "error", message: readError(error, subject()) });
      }
    }
  }

  function applyReview(keepEdits: boolean) {
    const review = conflict();
    if (review?.phase !== "ready") return;
    const values = keepEdits
      ? rebaseDraft(draft.values, draft.baseline, draftFields(review.latest), fields())
      : undefined;
    confirmDraft(review.latest, values);
  }

  useBeforeLeave((event) => {
    if (event.defaultPrevented || (!dirty() && !saving() && !publication.locked())) return;
    if (typeof event.to === "string") {
      if (event.to === canonicalPath) return;
      const destination = new URL(event.to, "http://editor.local");
      if (
        !metadata() &&
        destination.pathname === "/create" &&
        draftIdFrom(destination.search) === requestedId() &&
        seriesIdFrom(destination.search) === seriesId()
      ) {
        return;
      }
    }
    event.preventDefault();
    if (!leaveRequest() && !saving() && !publication.locked()) setLeaveRequest(event);
  });

  createEffect(
    () => dirty() || publication.locked(),
    (hasEdits) => {
      if (!hasEdits) return;
      function warn(event: BeforeUnloadEvent) {
        event.preventDefault();
        event.returnValue = true;
      }
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    },
  );

  createEffect(leaveRequest, (request) => {
    if (request && !leaveDialog.open) leaveDialog.showModal();
    if (!request && leaveDialog.open) leaveDialog.close();
  });

  async function saveAndLeave() {
    const request = leaveRequest();
    if (!request || saving()) return;
    const saved = await save();
    if (lifetime.signal.aborted || leaveRequest() !== request) return;
    setLeaveRequest(undefined);
    if (saved) request.retry(true);
  }

  function discardAndLeave() {
    const request = leaveRequest();
    if (!request || saving()) return;
    confirmDraft(draft.item);
    setLeaveRequest(undefined);
    request.retry(true);
  }

  const heading = () =>
    metadata() ? "Edit article" : requestedId() === null ? "New article" : "Edit draft";
  const persistence = () => {
    if (saving()) return { label: "Saving…", tone: "neutral" };
    if (!draft.item) return { label: "Unsaved", tone: "accent" };
    if (dirty()) return { label: "Unsaved changes", tone: "warning" };
    if (savedThisSession()) return { label: "Saved", tone: "success" };
    return metadata()
      ? { label: "Published", tone: "success" }
      : { label: "Draft", tone: "neutral" };
  };
  const readerURL = () => `/items/${encodeURIComponent(props.publishedId ?? "")}`;
  const saveLabel = () => (metadata() ? "Save Changes" : "Save Draft");
  const savingLabel = () => (metadata() ? "Saving changes…" : "Saving draft…");
  const canReview = () => conflict()?.phase === "ready";
  const reviewValues = createMemo(() => {
    const review = conflict();
    return review?.phase === "ready" ? draftFields(review.latest) : undefined;
  });
  const changedFields = createMemo(() => {
    const latest = reviewValues();
    return latest ? fields().filter(({ id }) => draftFieldChanged(id, latest, draft.baseline)) : [];
  });

  const loadFailure = () => {
    const result = current();
    return result && "message" in result && !isPending(loaded) ? result : undefined;
  };
  const hasEditor = () => {
    const result = current();
    return result && "item" in result;
  };

  return (
    <section class={styles.workspace} data-article-editor="">
      <Title>{heading()} · TaoTale</Title>
      <div class={styles.scrollArea} role="region" aria-label="Article editor" tabindex={0}>
        <div class={styles.content}>
          <header class={styles.header}>
            <div>
              <div class={styles.headerTitle}>
                <h1>{heading()}</h1>
                <Show when={hasEditor()}>
                  <span
                    class={["ui-badge", styles.stateBadge]}
                    data-tone={persistence().tone}
                    role="status"
                  >
                    <Show when={saving()}>
                      <LoaderCircle class={styles.spinner} size={13} aria-hidden="true" />
                    </Show>
                    {persistence().label}
                  </span>
                </Show>
              </div>
              <Show when={requestedId() === null && !metadata() && !parent()}>
                <p class={styles.subtitle}>Create reading material for your language library.</p>
              </Show>
            </div>
            <Show
              when={metadata() && requestedId() !== invalidAddress}
              fallback={
                <a href={libraryReturn("/library")} class="ui-button">
                  <ArrowLeft size={16} aria-hidden="true" />
                  Back to Library
                </a>
              }
            >
              <a href={readerURL()} state={JSON.stringify(location.state)} class="ui-button">
                <ArrowLeft size={16} aria-hidden="true" />
                Back to Reader
              </a>
            </Show>
          </header>
          <Show when={parent()}>
            {(series) => (
              <p>
                This chapter will be added at the end of{" "}
                <a href={"/series/" + series().id} state={JSON.stringify(location.state)}>
                  {series().title}
                </a>{" "}
                when saved or published.
              </p>
            )}
          </Show>
          <Show when={hasEditor() && draft.item}>
            {(item) => (
              <EditorMembership
                item={item()}
                disabled={saving() || publication.locked() || !!conflict()}
                update={(series) =>
                  setDraft((state) => {
                    if (state.item?.id === item().id) state.item.series = series;
                  })
                }
              />
            )}
          </Show>
          <Show when={!current() || isPending(loaded)}>
            <p role="status" class={styles.message}>
              Loading {subject()}…
            </p>
          </Show>
          <Show when={loadFailure()}>
            {(failure) => (
              <div class={styles.message}>
                <p role="alert">{failure().message}</p>
                <Show when={failure().retry}>
                  <button type="button" class="ui-button" onClick={() => refreshRequest(loaded)}>
                    Retry
                  </button>
                </Show>
              </div>
            )}
          </Show>
          <Show when={hasEditor()}>
            <form
              id="article-editor-form"
              class={styles.form}
              novalidate
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <DraftForm
                values={draft.values}
                errors={shownErrors()}
                languages={preferences.languages()}
                languageError={preferences.languageError()}
                retryLanguages={preferences.retryLanguages}
                saved={Boolean(draft.item || parent())}
                revisionHref={metadata() ? `${readerURL()}/edit?mode=revision` : undefined}
                topics={topics}
                saving={saving() || publication.locked()}
                cover={
                  <CoverPicker
                    imageId={draft.values.coverImageId}
                    disabled={saving() || publication.locked()}
                    uploading={coverUploading()}
                    setUploading={setCoverUploading}
                    change={(id) => setField("coverImageId", id)}
                  />
                }
                audio={
                  <AudioPanel
                    audio={audio}
                    saved={Boolean(draft.item)}
                    changed={synthesisInputsChanged()}
                    disabled={saving() || Boolean(conflict()) || publication.locked()}
                  />
                }
                update={setField}
              />
              <Show when={saveError()}>
                <p role="alert" class={styles.alert}>
                  {saveError()}
                </p>
              </Show>
              <Show when={publication.message()}>
                <p role="alert" class={styles.alert}>
                  {publication.message()}
                </p>
              </Show>
              <Show when={parentFailed()}>
                <div class={styles.alert} role="alert">
                  <p>
                    This Series is unavailable. Your edits are still here. You can keep working and
                    save outside the Series.
                  </p>
                  <button
                    type="button"
                    class="ui-button"
                    disabled={saving() || publication.locked()}
                    onClick={() => {
                      setStandalone(true);
                      setParentFailed(false);
                      setSaveError("");
                      publication.clearMessage();
                    }}
                  >
                    Continue as standalone
                  </button>
                </div>
              </Show>
              <Show when={conflict()}>
                <section class={styles.review} aria-labelledby="draft-review">
                  <h2 id="draft-review">Review the latest {subject()}</h2>
                  <p role="alert">
                    This {subject()} changed since you opened it. Your edits are still here.
                  </p>
                  <Show
                    when={canReview()}
                    fallback={
                      <div class={styles.reviewActions}>
                        <Show
                          when={(() => {
                            const review = conflict();
                            return review?.phase === "error" ? review.message : undefined;
                          })()}
                        >
                          {(message) => <p role="alert">{message()}</p>}
                        </Show>
                        <button
                          type="button"
                          class="ui-button"
                          disabled={conflict()?.phase === "loading"}
                          onClick={() => void reviewLatest()}
                        >
                          {conflict()?.phase === "loading"
                            ? "Loading latest version…"
                            : "Load latest version"}
                        </button>
                      </div>
                    }
                  >
                    <Show
                      when={changedFields().length}
                      fallback={<p>The editable fields match the version you opened.</p>}
                    >
                      <For each={changedFields()}>
                        {({ id, label }) => (
                          <div class={styles.comparison}>
                            <h3>{label}</h3>
                            <dl>
                              <div>
                                <dt>Latest saved</dt>
                                <dd>{fieldText(id, reviewValues()?.[id], topics.items())}</dd>
                              </div>
                              <div>
                                <dt>{metadata() ? "Your edits" : "Your draft"}</dt>
                                <dd>{fieldText(id, draft.values[id], topics.items())}</dd>
                              </div>
                            </dl>
                          </div>
                        )}
                      </For>
                    </Show>
                    <p>
                      Keeping your edits applies them to the latest version. Review and save when
                      ready.
                    </p>
                    <div class={styles.actions}>
                      <button
                        type="button"
                        class="ui-button"
                        disabled={coverUploading()}
                        onClick={() => applyReview(false)}
                      >
                        Use latest version
                      </button>
                      <button
                        type="button"
                        class="ui-button ui-button--primary"
                        disabled={coverUploading()}
                        onClick={() => applyReview(true)}
                      >
                        Keep my edits
                      </button>
                    </div>
                  </Show>
                </section>
              </Show>
            </form>
          </Show>
        </div>
      </div>
      <Show when={hasEditor()}>
        <footer class={styles.actionBar}>
          <div class={styles.actionBarInner}>
            <div class={styles.readiness} aria-live="polite" aria-atomic="true">
              <Show
                when={!metadata()}
                fallback={
                  <p>
                    <strong>
                      {conflict()
                        ? "Review required"
                        : dirty()
                          ? "Save your changes"
                          : "Article metadata"}
                    </strong>
                  </p>
                }
              >
                <div
                  class={styles.readinessTitle}
                  data-ready={!publication.reason() ? "true" : undefined}
                >
                  <Show
                    when={!publication.reason()}
                    fallback={<CircleDot size={16} aria-hidden="true" />}
                  >
                    <CircleCheck size={16} aria-hidden="true" />
                  </Show>
                  <strong>
                    {publication.pending()
                      ? "Publishing article…"
                      : publication.reason()
                        ? "Not ready to publish"
                        : "Ready to publish"}
                  </strong>
                </div>
                <p id="publish-reason" class={styles.hint}>
                  {publication.pending()
                    ? ""
                    : publication.reason() || "Article content and audio are ready."}
                </p>
              </Show>
              <Show when={synthesisInputsChanged() && draft.item?.audioStatus === "READY"}>
                <p>Saving these text changes will make the current audio outdated.</p>
              </Show>
            </div>
            <div class={styles.footerActions}>
              <button
                type="submit"
                form="article-editor-form"
                class={["ui-button", { "ui-button--primary": metadata() }]}
                disabled={
                  saving() ||
                  coverUploading() ||
                  publication.locked() ||
                  audio.submitting() ||
                  Boolean(conflict()) ||
                  (Boolean(draft.item) && !dirty())
                }
              >
                {saveLabel()}
              </button>
              <Show when={!metadata()}>
                <button
                  type="button"
                  class="ui-button ui-button--primary"
                  disabled={
                    publication.pending() ||
                    (Boolean(publication.reason()) && !publication.uncertain())
                  }
                  aria-describedby={publication.reason() ? "publish-reason" : undefined}
                  onClick={() => void publication.submit()}
                >
                  <Send size={15} aria-hidden="true" />
                  {publication.uncertain() ? "Recover publication" : "Publish to Library"}
                </button>
              </Show>
            </div>
          </div>
        </footer>
      </Show>
      <dialog
        class={["ui-dialog", styles.dialog]}
        ref={leaveDialog}
        aria-labelledby="draft-leave-heading"
        aria-describedby="draft-leave-description"
        onCancel={(event) => {
          event.preventDefault();
          if (!saving()) setLeaveRequest(undefined);
        }}
      >
        <h2 id="draft-leave-heading">Leave this {subject()}?</h2>
        <p id="draft-leave-description">
          {saving() ? savingLabel() : "Your changes have not been saved."}
        </p>
        <div class={styles.actions}>
          <button
            type="button"
            class="ui-button"
            autofocus
            disabled={saving()}
            onClick={() => setLeaveRequest(undefined)}
          >
            Stay
          </button>
          <button type="button" class="ui-button" disabled={saving()} onClick={discardAndLeave}>
            Leave Without Saving
          </button>
          <button
            type="button"
            class="ui-button ui-button--primary"
            disabled={saving() || coverUploading() || audio.submitting() || Boolean(conflict())}
            onClick={() => void saveAndLeave()}
          >
            {saveLabel()} &amp; Leave
          </button>
        </div>
      </dialog>
    </section>
  );
}

function fieldText(
  name: (typeof editableFields)[number]["id"],
  value: DraftFields[typeof name] | undefined,
  topics?: Topic[],
) {
  if (name === "difficulty") return difficulties.find((entry) => entry.value === value)?.label;
  if (name === "speakingRate") return value ? `${value}×` : "Default";
  if (name === "voiceId") return value ?? "Default";
  if (name === "coverImageId") {
    return typeof value === "string" ? (
      <img class={styles.coverComparison} src={coverURL(value)} alt="Cover preview" />
    ) : (
      "No cover"
    );
  }
  if (Array.isArray(value)) {
    return (
      value
        .map((id) => topics?.find((topic) => topic.id === id)?.name ?? "Unavailable topic")
        .join(", ") || "None"
    );
  }
  return value || "Empty";
}
