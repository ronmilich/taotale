import { ChevronLeft, ChevronRight, X } from "@lucide/solid";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  createStore,
  onSettled,
} from "solid-js";
import {
  ApiError,
  createVocabulary,
  deleteVocabulary,
  linkVocabularyReference,
  patchVocabulary,
  type VocabularyDetail,
  type VocabularyStatus,
} from "../../api/client";
import type { Language } from "../../preferences/storage";
import type { useTopics } from "../topics/TopicsProvider";
import styles from "./Vocabulary.module.css";
import VocabularyReferences from "./VocabularyReferences";
import { WordTopics } from "./WordBadges";
import WordFields from "./WordFields";
import { statusLabel, statuses, wordError, wordPatch, wordValues, type WordValues } from "./words";

type Mutation = "save" | "status" | "delete" | "link";
export type PanelGuard = (next: () => void) => boolean;

export default function VocabularyWordEditor(props: {
  language: Language;
  id?: string;
  loaded?: VocabularyDetail | "missing" | "failed";
  loading: boolean;
  wordStatus: (entry: VocabularyDetail) => VocabularyStatus;
  reload: () => void;
  disabled: boolean;
  topics: ReturnType<typeof useTopics>;
  close: () => void;
  open: (id: string) => void;
  previous: boolean;
  next: boolean;
  step: (direction: -1 | 1) => void;
  registerGuard: (guard: PanelGuard | undefined) => void;
  busyChanged: (busy: boolean) => void;
  changed: (message: string) => void;
}) {
  const [mode, setMode] = createSignal<"view" | "edit" | "create">(() =>
    props.id ? "view" : "create",
  );
  const [entry, setEntry] = createSignal<VocabularyDetail | undefined>((previous) =>
    typeof props.loaded === "object" ? props.loaded : previous,
  );
  const [values, setValues] = createStore(wordValues());
  const [draftStatus, setDraftStatus] = createSignal<VocabularyStatus>("LEARNING");
  const [baseline, setBaseline] = createSignal<{
    values: WordValues;
    status: VocabularyStatus;
  }>({ values: wordValues(), status: "LEARNING" });
  const [pending, setPending] = createSignal<Mutation>();
  const [error, setError] = createSignal("");
  const [duplicate, setDuplicate] = createSignal<string>();
  const [leave, setLeave] = createSignal<() => void>();
  const patch = createMemo(() => {
    const changes = wordPatch(values, baseline().values);
    if (draftStatus() !== baseline().status) changes.status = draftStatus();
    return changes;
  });
  const dirty = () => mode() !== "view" && Object.keys(patch()).length > 0;
  const disabled = () =>
    props.disabled || Boolean(pending()) || props.loading || props.loaded === "missing";
  const loadError = () => {
    if (props.loading) return "";
    if (props.loaded === "missing") return "This entry is no longer available.";
    if (props.loaded === "failed") return "Could not load the vocabulary entry.";
    return "";
  };

  let heading!: HTMLHeadingElement;
  let content!: HTMLDivElement;
  let dialog!: HTMLDialogElement;
  let mounted = true;
  onSettled(() => {
    heading.focus({ preventScroll: true });
    props.registerGuard(guard);
    return () => {
      mounted = false;
      props.registerGuard(undefined);
    };
  });

  createEffect(leave, (next) => {
    if (next && !dialog.open) dialog.showModal();
    if (!next && dialog.open) dialog.close();
  });

  createEffect(dirty, (hasEdits) => {
    if (!hasEdits) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  function guard(next: () => void) {
    if (pending()) return true;
    if (!dirty()) return false;
    if (!leave()) setLeave(() => next);
    return true;
  }

  function requestChange(next: () => void) {
    if (!guard(next)) next();
  }

  function beginEditing(current: VocabularyDetail) {
    const fields = wordValues(current);
    setValues((draft) => {
      Object.assign(draft, fields, { topicIds: [...fields.topicIds] });
    });
    setDraftStatus(current.status);
    setBaseline({ values: fields, status: current.status });
    setError("");
    setMode("edit");
    content.scrollTop = 0;
    queueMicrotask(() => content.querySelector("textarea")?.focus({ preventScroll: true }));
  }

  function showWord() {
    setMode("view");
    setError("");
    setDuplicate(undefined);
    content.scrollTop = 0;
    heading.focus({ preventScroll: true });
  }

  async function mutate<T>(kind: Mutation, work: () => Promise<T>) {
    if (disabled()) return;
    setPending(kind);
    props.busyChanged(true);
    setDuplicate(undefined);
    setError("");
    try {
      return await work();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "DUPLICATE_VOCABULARY") {
        setDuplicate(
          typeof cause.details?.existingId === "string" ? cause.details.existingId : undefined,
        );
        setError("This word is already in this language’s vocabulary.");
      } else if (kind === "status") {
        const status = entry()?.status;
        setError(
          status
            ? `Could not confirm the status change. Last confirmed status is ${statusLabel[status]}.`
            : "Could not confirm the status change.",
        );
      } else {
        setError(
          {
            save: "Could not save the word. Your edits are still here.",
            delete: "Could not delete the word.",
            link: "Could not link the text. Try again.",
          }[kind],
        );
      }
    } finally {
      setPending(undefined);
      props.busyChanged(false);
    }
  }

  async function save(next?: () => void) {
    const invalid = wordError(values, props.language);
    if (invalid) {
      setError(invalid);
      return;
    }
    const current = entry();
    if (current && !dirty()) return;
    const changes = patch();
    const languageCode = props.language;
    const word = values.word.trim();
    const saved = await mutate("save", () =>
      current
        ? patchVocabulary(current.id, changes)
        : createVocabulary({ ...changes, languageCode, word }),
    );
    if (!saved) return;
    props.changed(`“${saved.word}” saved.`);
    if (!mounted) return;
    if (next) {
      if (current) {
        setEntry(saved);
        showWord();
      }
      next();
    } else if (current) {
      setEntry(saved);
      showWord();
    } else {
      props.open(saved.id);
    }
  }

  async function changeStatus(current: VocabularyDetail, status: VocabularyStatus) {
    if (current.status === status) return;
    const saved = await mutate("status", () => patchVocabulary(current.id, { status }));
    if (!saved) return;
    if (mounted) setEntry(saved);
    props.changed(`“${saved.word}” is now ${statusLabel[saved.status]}.`);
  }

  async function linkText(current: VocabularyDetail, itemId: string) {
    const linked = await mutate("link", () => linkVocabularyReference(current.id, itemId));
    if (!linked) return false;
    if (mounted) props.reload();
    props.changed(`Text linked to “${current.word}”.`);
    return true;
  }

  async function remove(current: VocabularyDetail) {
    if (disabled() || !window.confirm(`Delete “${current.word}” and its article links?`)) return;
    const removed = await mutate("delete", async () => {
      await deleteVocabulary(current.id);
      return true;
    });
    if (!removed) return;
    props.changed(`“${current.word}” deleted.`);
    if (mounted) props.close();
  }

  function discard() {
    const next = leave();
    setLeave(undefined);
    if (next) next();
  }

  const formId = "vocabulary-word-form";
  const showingWord = () => mode() === "view";
  return (
    <section class={styles.detail} aria-label={props.id ? "Word details" : "Add word"}>
      <header class={styles.panelHeader}>
        <h2 ref={heading} tabindex={-1}>
          {props.id ? (showingWord() ? "Word details" : "Edit word") : "Add word"}
        </h2>
        <button
          type="button"
          class="ui-button ui-button--quiet ui-button--compact ui-button--icon"
          aria-label="Close details"
          disabled={Boolean(pending())}
          onClick={() => requestChange(props.close)}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div class={styles.detailBody} ref={content}>
        <Show when={props.id && !entry() && !loadError()}>
          <p role="status" class={styles.muted}>
            Loading word…
          </p>
        </Show>
        <Show when={loadError()}>
          <div class={styles.controls}>
            <p role="alert" class={styles.error}>
              {loadError()}
            </p>
            <button type="button" class="ui-button" onClick={() => props.reload()}>
              Retry word
            </button>
          </div>
        </Show>
        <Show when={error()}>
          <p role="alert" class={styles.error}>
            {error()}
          </p>
        </Show>
        <Show when={duplicate()}>
          {(id) => (
            <button
              type="button"
              class="ui-button"
              onClick={() => requestChange(() => props.open(id()))}
            >
              Open existing entry
            </button>
          )}
        </Show>
        <Show
          when={showingWord()}
          fallback={
            <form
              id={formId}
              novalidate
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <WordFields
                language={props.language}
                values={values}
                topics={props.topics}
                disabled={disabled()}
                searchableTopics
                statusField={
                  <div class="ui-field">
                    <label class="ui-label ui-label--muted" for="vocabulary-edit-status">
                      Status
                    </label>
                    <select
                      class="ui-select ui-select--full"
                      id="vocabulary-edit-status"
                      value={draftStatus()}
                      onChange={(event) =>
                        setDraftStatus(event.currentTarget.value as VocabularyStatus)
                      }
                    >
                      <For each={statuses}>
                        {(status) => (
                          <option value={status} selected={draftStatus() === status}>
                            {statusLabel[status]}
                          </option>
                        )}
                      </For>
                    </select>
                  </div>
                }
                change={(key, value) =>
                  setValues((draft) => {
                    draft[key] = value;
                  })
                }
              />
            </form>
          }
        >
          <Show when={entry()}>
            {(current) => (
              <>
                <div class={styles.wordHeading}>
                  <div>
                    <h3 class={styles.word} lang={props.language}>
                      {current().word}
                    </h3>
                    <Show when={current().reading}>
                      <p>{current().reading}</p>
                    </Show>
                  </div>
                  <select
                    class={["ui-select", styles.statusSelect]}
                    aria-label="Learning status"
                    aria-busy={pending() === "status" ? "true" : "false"}
                    disabled={disabled()}
                    value={props.wordStatus(current())}
                    onChange={(event) => {
                      const status = event.currentTarget.value as VocabularyStatus;
                      event.currentTarget.value = props.wordStatus(current());
                      void changeStatus(current(), status);
                    }}
                  >
                    <For each={statuses}>
                      {(status) => (
                        <option value={status} selected={props.wordStatus(current()) === status}>
                          {statusLabel[status]}
                        </option>
                      )}
                    </For>
                  </select>
                </div>
                <dl class={styles.wordMetadata}>
                  <div>
                    <dt>Meaning</dt>
                    <dd class={styles.word}>{current().meaning || "No meaning yet."}</dd>
                  </div>
                  <div>
                    <dt>Topics</dt>
                    <dd>
                      <Show
                        when={current().topicIds.length}
                        fallback={<span class={styles.muted}>No topics yet.</span>}
                      >
                        <WordTopics ids={current().topicIds} topics={props.topics.items()} />
                      </Show>
                    </dd>
                  </div>
                  <div>
                    <dt>Notes</dt>
                    <dd class={styles.word}>{current().note || "No notes yet."}</dd>
                  </div>
                </dl>
                <VocabularyReferences
                  entry={current()}
                  disabled={disabled()}
                  link={(id) => linkText(current(), id)}
                />
              </>
            )}
          </Show>
        </Show>
      </div>
      <footer class={styles.panelFooter}>
        <Show
          when={!showingWord()}
          fallback={
            <>
              <div class={styles.controls}>
                <Show when={entry()}>
                  {(current) => (
                    <>
                      <button
                        type="button"
                        class="ui-button ui-button--primary"
                        disabled={disabled()}
                        onClick={() => beginEditing(current())}
                      >
                        Edit word
                      </button>
                      <button
                        type="button"
                        class="ui-button ui-button--text ui-button--danger ui-button--compact"
                        disabled={disabled()}
                        onClick={() => void remove(current())}
                      >
                        {pending() === "delete" ? "Deleting word…" : "Delete word"}
                      </button>
                    </>
                  )}
                </Show>
              </div>
              <div class={styles.stepControls}>
                <button
                  type="button"
                  class={["ui-button ui-button--compact ui-button--icon", styles.iconButton]}
                  aria-label="Previous word"
                  disabled={!props.previous || props.disabled || Boolean(pending())}
                  onClick={() => props.step(-1)}
                >
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class={["ui-button ui-button--compact ui-button--icon", styles.iconButton]}
                  aria-label="Next word"
                  disabled={!props.next || props.disabled || Boolean(pending())}
                  onClick={() => props.step(1)}
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            </>
          }
        >
          <button
            type="button"
            class="ui-button"
            disabled={Boolean(pending())}
            onClick={() => requestChange(props.id ? showWord : props.close)}
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            class="ui-button ui-button--primary"
            disabled={disabled() || (mode() === "edit" && !dirty())}
          >
            {pending() === "save" ? "Saving word…" : props.id ? "Save changes" : "Save word"}
          </button>
        </Show>
      </footer>
      <dialog
        class={["ui-dialog", styles.dialog]}
        aria-labelledby="vocabulary-unsaved"
        ref={dialog}
        onCancel={(event) => {
          event.preventDefault();
          setLeave(undefined);
        }}
      >
        <h2 id="vocabulary-unsaved">Unsaved changes</h2>
        <p>Save your changes before leaving this form?</p>
        <div class={styles.controls}>
          <button type="button" class="ui-button" autofocus onClick={() => setLeave(undefined)}>
            Stay
          </button>
          <button type="button" class="ui-button" onClick={discard}>
            Discard changes
          </button>
          <button
            type="button"
            class="ui-button ui-button--primary"
            onClick={() => {
              const next = leave();
              setLeave(undefined);
              if (next) void save(next);
            }}
          >
            Save changes
          </button>
        </div>
      </dialog>
    </section>
  );
}
