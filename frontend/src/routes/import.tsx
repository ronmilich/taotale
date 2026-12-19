import { ArrowRight, BookText, ChevronDown, Copy, Eye, FileInput, LibraryBig } from "@lucide/solid";
import { useBeforeLeave, useLocation } from "@solidjs/router";
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onSettled } from "solid-js";
import {
  previewVocabularyImport,
  type VocabularyImportEntry,
  type VocabularyImportPreview,
} from "../api/client";
import Page from "../components/Page";
import styles from "../features/import/Import.module.css";
import ImportReview from "../features/import/ImportReview";
import ImportResults from "../features/import/ImportResults";
import JsonSource, { ImportFooter, ImportTools, readJsonFile } from "../features/import/JsonSource";
import LibraryContentImport from "../features/import/LibraryContentImport";
import ReviewEditor from "../features/import/ReviewEditor";
import {
  confirmRequest,
  defaultSelection,
  exceedsTopicLimit,
  importExample,
  importPrompt,
  keepReviewSelection,
  maxBytes,
  parseSource,
  utf8Bytes,
} from "../features/import/review";
import { useImportConfirmation } from "../features/import/useImportConfirmation";
import { useTopics } from "../features/topics/TopicsProvider";
import { useVocabularyChanges } from "../features/vocabulary/words";
import { usePreferences } from "../preferences/Preferences";
import type { Language } from "../preferences/storage";

type Review = { result: VocabularyImportPreview; entries: string[]; source: string };
const discardMessage = "Discard the current vocabulary import?";

export default function ImportCenter() {
  const location = useLocation();
  const library = () => new URLSearchParams(location.search).get("category") === "library";
  return (
    <Page
      title="Import Center"
      description={
        library()
          ? "Import drafts, new series, or both. Chapters keep their order."
          : "Review new words and duplicates before saving."
      }
    >
      <div class={styles.panel}>
        <nav class={styles.categories} aria-label="Import category">
          <a
            class="ui-button ui-button--quiet ui-button--toggle"
            href="/import"
            aria-current={!library() ? "page" : undefined}
          >
            <BookText size={18} aria-hidden="true" /> Vocabulary
          </a>
          <a
            class="ui-button ui-button--quiet ui-button--toggle"
            href="/import?category=library"
            aria-current={library() ? "page" : undefined}
          >
            <LibraryBig size={18} aria-hidden="true" /> Items &amp; Series
          </a>
        </nav>
        <Show when={library()} fallback={<VocabularyImport />}>
          <LibraryContentImport />
        </Show>
      </div>
    </Page>
  );
}

function VocabularyImport() {
  const preferences = usePreferences();
  const [chosenLanguage, setLanguage] = createSignal<Language>();
  const language = () => chosenLanguage() ?? preferences.language();
  const [source, setSource] = createSignal("");
  const [review, setReview] = createSignal<Review>();
  const [open, setOpen] = createSignal(false);
  const [editing, setEditing] = createSignal<number>();
  const [selection, setSelection] = createSignal<number[]>([]);
  const [topics, setTopics] = createSignal<string[]>([]);
  const [append, setAppend] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const bytes = createMemo(() => utf8Bytes(source()));
  const dirty = () => Boolean(source() || review());
  const topicCatalog = useTopics();
  const broadcast = useVocabularyChanges(() => {});
  const confirmation = useImportConfirmation((receipt) => {
    resetReview();
    setSource("");
    setNotice("");
    broadcast(receipt.languageCode);
  });
  const locked = () => confirmation.saving() || confirmation.problem()?.kind === "unknown";
  const confirmationError = () => {
    const problem = confirmation.problem();
    return problem?.kind === "conflict" || problem?.kind === "rejected"
      ? problem.error.message
      : "";
  };
  const canConfirm = () => {
    const current = review();
    return (
      current &&
      selection().length > 0 &&
      !locked() &&
      !busy() &&
      confirmation.problem()?.kind !== "conflict" &&
      !exceedsTopicLimit(current.result, selection(), topics(), append())
    );
  };
  let dialog!: HTMLDialogElement;
  let heading!: HTMLHeadingElement;
  let editOpener: HTMLButtonElement | undefined;
  let request: AbortController | undefined;
  let fileRead = 0;

  onCleanup(() => {
    request?.abort();
    fileRead++;
  });
  useBeforeLeave((event) => {
    if (event.defaultPrevented) return;
    if (confirmation.saving()) {
      event.preventDefault();
      return;
    }
    const message = locked()
      ? "The import may already be saved. Leave this page and lose the recovery request?"
      : discardMessage;
    if (dirty() && !window.confirm(message)) event.preventDefault();
  });
  onSettled(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });
  createEffect(open, (visible) => {
    if (visible && !dialog.open) {
      dialog.showModal();
      heading.focus();
    } else if (!visible && dialog.open) dialog.close();
  });

  function resetReview() {
    request?.abort();
    request = undefined;
    setBusy(false);
    setOpen(false);
    setEditing(undefined);
    setReview(undefined);
    setSelection([]);
    setTopics([]);
    setAppend(false);
    setError("");
    confirmation.clearProblem();
  }
  function replaceSource(next: string) {
    if (dirty() && !window.confirm(discardMessage)) return;
    fileRead++;
    resetReview();
    setSource(next);
    setNotice("");
  }
  function changeLanguage(next: Language, select: HTMLSelectElement) {
    if (next === language()) return;
    if (
      review() &&
      !window.confirm(
        "Change the import language and discard the review selections? The JSON stays.",
      )
    ) {
      select.value = language();
      return;
    }
    fileRead++;
    setLanguage(next);
    resetReview();
    setNotice("");
  }
  async function loadFile(file: File) {
    const reading = ++fileRead;
    try {
      const text = await readJsonFile(file);
      if (reading === fileRead) replaceSource(text);
    } catch (cause) {
      if (reading === fileRead)
        setError(cause instanceof TypeError ? "Choose a valid UTF-8 JSON file." : message(cause));
    }
  }
  let examples!: HTMLDivElement;
  let preview!: HTMLDialogElement;
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${label} copied.`);
    } catch {
      setNotice(
        "Clipboard unavailable. Open Examples and choose View example and prompt to copy manually.",
      );
    }
  }
  function stopEditing() {
    setEditing(undefined);
    setError("");
    requestAnimationFrame(() => {
      if (editOpener?.isConnected) editOpener.focus();
      else heading.focus();
    });
  }
  async function fetchReview(
    text: string,
    entries: string[],
    revision?: { previous: Review; id?: number; conflict?: boolean; resetTopics?: boolean },
  ) {
    const code = language();
    const current = new AbortController();
    request?.abort();
    request = current;
    setBusy(true);
    setError("");
    try {
      const result = await previewVocabularyImport(
        code,
        text,
        AbortSignal.any([current.signal, AbortSignal.timeout(15_000)]),
      );
      if (current !== request) return;
      setSelection(
        revision
          ? keepReviewSelection(revision.previous.result, result, selection(), revision.id)
          : defaultSelection(result.rows),
      );
      setReview({ result, entries, source: text });
      if (revision?.id !== undefined) {
        setSource(text);
        stopEditing();
      }
      if (revision?.conflict) {
        confirmation.clearProblem();
        if (revision.resetTopics) {
          setTopics([]);
          setAppend(false);
          topicCatalog.reload();
        }
        setNotice(
          revision.resetTopics
            ? "Review refreshed. Choose batch Topics again."
            : "Review refreshed. Check the selection before importing.",
        );
      }
      setOpen(true);
    } catch (cause) {
      if (current === request) setError(message(cause));
    } finally {
      if (current === request) {
        request = undefined;
        setBusy(false);
      }
    }
  }
  function startReview() {
    if (busy()) return;
    const existing = review();
    if (existing?.source === source() && existing.result.languageCode === language()) {
      setOpen(true);
      return;
    }
    try {
      const text = source();
      void fetchReview(text, parseSource(text));
    } catch (cause) {
      setError(message(cause));
    }
  }
  function edit(entry: VocabularyImportEntry) {
    const previous = review();
    const id = editing();
    if (!previous || id === undefined || busy()) return;
    const entries = previous.entries.with(id, JSON.stringify(entry));
    const text = `[${entries.join(",")}]`;
    if (utf8Bytes(text) > maxBytes) {
      setError("The edited review would exceed 1,000,000 UTF-8 bytes.");
      return;
    }
    void fetchReview(text, entries, { previous, id });
  }
  function rePreview() {
    const current = review();
    const problem = confirmation.problem();
    if (!current || busy() || problem?.kind !== "conflict") return;
    const details = problem.error.details as
      | { rowId?: number; issues?: { code: string }[] }
      | undefined;
    const resetTopics =
      details?.rowId === undefined &&
      details?.issues?.some(({ code }) => code === "TOPIC_CONFLICT");
    void fetchReview(current.source, current.entries, {
      previous: current,
      conflict: true,
      resetTopics,
    });
  }
  function confirm() {
    const current = review();
    if (!current || !canConfirm()) return;
    setNotice("");
    confirmation.confirm(
      confirmRequest(current.result, current.entries, selection(), topics(), append()),
    );
  }
  function startOver() {
    confirmation.reset();
    requestAnimationFrame(() => document.getElementById("import-json")?.focus());
  }

  return (
    <>
      <Show when={confirmation.receipt()}>
        {(receipt) => (
          <ImportResults
            receipt={receipt()}
            languageName={
              preferences.languages()?.find((entry) => entry.code === receipt().languageCode)
                ?.displayName
            }
            syncBusy={confirmation.syncBusy()}
            syncProblem={confirmation.syncProblem()}
            retry={() => void confirmation.checkSync(true)}
            refresh={() => void confirmation.checkSync(false)}
            startOver={startOver}
          />
        )}
      </Show>
      <Show when={!confirmation.receipt()}>
        <section class={styles.content} aria-label="Vocabulary">
          <ImportTools load={loadFile}>
            <select
              aria-label="Import language"
              title="Import language"
              class="ui-select"
              value={language()}
              disabled={!preferences.languages()?.length}
              onChange={(event) =>
                changeLanguage(event.currentTarget.value as Language, event.currentTarget)
              }
            >
              <For each={preferences.languages()}>
                {(item) => (
                  <option selected={item.code === language()} value={item.code}>
                    {item.displayName}
                  </option>
                )}
              </For>
            </select>
            <button class="ui-button ui-button--quiet" type="button" popovertarget="examples">
              Examples <ChevronDown size={16} aria-hidden="true" />
            </button>
            <div class="ui-dropdown ui-dropdown--menu" id="examples" ref={examples} popover="auto">
              <button
                class="ui-button ui-button--quiet"
                type="button"
                onClick={() => {
                  examples.hidePopover();
                  replaceSource(importExample(language()));
                }}
              >
                <FileInput size={16} aria-hidden="true" /> Load example
              </button>
              <button
                class="ui-button ui-button--quiet"
                type="button"
                onClick={() => {
                  examples.hidePopover();
                  void copy(importExample(language()), "Example JSON");
                }}
              >
                <Copy size={16} aria-hidden="true" /> Copy example JSON
              </button>
              <button
                class="ui-button ui-button--quiet"
                type="button"
                onClick={() => {
                  examples.hidePopover();
                  void copy(importPrompt(language()), "AI prompt");
                }}
              >
                <Copy size={16} aria-hidden="true" /> Copy AI prompt
              </button>
              <button
                class="ui-button ui-button--quiet"
                type="button"
                onClick={() => {
                  examples.hidePopover();
                  preview.showModal();
                }}
              >
                <Eye size={16} aria-hidden="true" /> View example and prompt
              </button>
            </div>
          </ImportTools>
          <dialog ref={preview} class="ui-dialog" aria-labelledby="example-title">
            <h2 id="example-title">Vocabulary example</h2>
            <pre class={styles.example}>{importExample(language())}</pre>
            <h2>AI prompt</h2>
            <p>{importPrompt(language())}</p>
            <button type="button" class="ui-button" onClick={() => preview.close()}>
              Close
            </button>
          </dialog>
          <Show when={preferences.languageError()}>
            <button type="button" class="ui-button" onClick={preferences.retryLanguages}>
              Retry loading languages
            </button>
          </Show>
          <Show when={preferences.languages()?.length === 0}>
            <p role="status">No learning languages are enabled.</p>
          </Show>
          <Show when={notice()}>
            <p role="status">{notice()}</p>
          </Show>
          <JsonSource
            label="Vocabulary JSON"
            load={loadFile}
            value={source()}
            change={(text) => {
              fileRead++;
              resetReview();
              setSource(text);
            }}
          />
          <Show when={!open() && (error() || bytes() > maxBytes)}>
            <p role="alert">{error() || "Use at most 1,000,000 UTF-8 bytes."}</p>
          </Show>
          <ImportFooter bytes={bytes()} vocabulary>
            <button
              class="ui-button ui-button--quiet"
              type="button"
              disabled={!dirty()}
              onClick={() => replaceSource("")}
            >
              Clear
            </button>
            <button
              class="ui-button ui-button--primary"
              type="button"
              onClick={startReview}
              disabled={
                busy() ||
                !source().trim() ||
                bytes() > maxBytes ||
                !preferences.languages()?.some((item) => item.code === language())
              }
            >
              {busy() ? "Reviewing…" : "Review import"} <ArrowRight size={17} aria-hidden="true" />
            </button>
          </ImportFooter>
        </section>
      </Show>
      <dialog
        ref={dialog}
        class={["ui-dialog", styles.dialog]}
        aria-labelledby="review-title"
        onCancel={(event) => {
          event.preventDefault();
          if (busy() || locked()) return;
          if (editing() !== undefined) stopEditing();
          else setOpen(false);
        }}
      >
        <header class={styles.dialogHeader}>
          <h2 id="review-title" ref={heading} tabindex="-1">
            Review vocabulary
          </h2>
          <p>
            {
              preferences.languages()?.find((item) => item.code === review()?.result.languageCode)
                ?.displayName
            }
          </p>
        </header>
        <Show when={review()}>
          {(state) => (
            <>
              <div hidden={editing() !== undefined}>
                <fieldset class="ui-fieldset" disabled={locked() || busy()}>
                  <ImportReview
                    preview={state().result}
                    entries={state().entries}
                    selected={selection()}
                    selection={setSelection}
                    topicIds={topics()}
                    changeTopics={setTopics}
                    append={append()}
                    changeAppend={setAppend}
                    edit={(id, opener) => {
                      editOpener = opener;
                      setEditing(id);
                    }}
                  />
                </fieldset>
                <div class={styles.confirmation}>
                  <Show when={confirmation.saving()}>
                    <p role="status">Saving vocabulary…</p>
                  </Show>
                  <Show when={confirmation.problem()?.kind === "unknown"}>
                    <p role="alert">
                      The save outcome is unknown. Recover the result using this review.
                    </p>
                    <div class={styles.actions}>
                      <button
                        ref={(el) => queueMicrotask(() => el.focus())}
                        class="ui-button ui-button--primary"
                        type="button"
                        onClick={confirmation.recover}
                      >
                        Recover import
                      </button>
                    </div>
                  </Show>
                  <Show when={confirmationError()}>
                    <p role="alert">{confirmationError()}</p>
                  </Show>
                  <Show when={error()}>
                    <p role="alert">{error()}</p>
                  </Show>
                  <Show when={notice()}>
                    <p role="status">{notice()}</p>
                  </Show>
                  <Show when={!locked()}>
                    <div class={styles.actions}>
                      <Show
                        when={confirmation.problem()?.kind === "conflict"}
                        fallback={
                          <button
                            class="ui-button ui-button--primary"
                            disabled={!canConfirm()}
                            type="button"
                            onClick={confirm}
                          >
                            Import {selection().length}{" "}
                            {selection().length === 1 ? "word" : "words"}
                          </button>
                        }
                      >
                        <button
                          class="ui-button ui-button--primary"
                          disabled={busy()}
                          type="button"
                          onClick={rePreview}
                        >
                          {busy() ? "Refreshing review…" : "Refresh review"}
                        </button>
                      </Show>
                      <button
                        class="ui-button"
                        type="button"
                        disabled={busy()}
                        onClick={() => setOpen(false)}
                      >
                        Back to JSON
                      </button>
                      <button
                        class="ui-button"
                        type="button"
                        disabled={busy()}
                        onClick={() => replaceSource("")}
                      >
                        Discard import
                      </button>
                    </div>
                  </Show>
                </div>
              </div>
              <Show
                when={editing() === undefined ? undefined : state().result.rows[editing()!]}
                keyed
              >
                {(row) => (
                  <ReviewEditor
                    row={row}
                    raw={state().entries[row.rowId]}
                    language={state().result.languageCode}
                    busy={busy()}
                    error={error()}
                    save={edit}
                    cancel={stopEditing}
                  />
                )}
              </Show>
            </>
          )}
        </Show>
      </dialog>
    </>
  );
}

function message(cause: unknown) {
  if (cause instanceof SyntaxError) return `Invalid JSON. ${cause.message}`;
  return cause instanceof Error ? cause.message : "Unable to review this import.";
}
