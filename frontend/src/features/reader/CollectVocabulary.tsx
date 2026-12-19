import {
  Errored,
  Loading,
  Show,
  createMemo,
  createSignal,
  createStore,
  isPending,
  onSettled,
} from "solid-js";
import {
  ApiError,
  createVocabulary,
  linkVocabularyReference,
  lookupVocabulary,
  type Item,
} from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import type { useTopics } from "../topics/TopicsProvider";
import WordFields from "../vocabulary/WordFields";
import { WordStatus } from "../vocabulary/WordBadges";
import styles from "../vocabulary/Vocabulary.module.css";
import { wordError, wordValues, type WordValues } from "../vocabulary/words";

export default function CollectVocabulary(props: {
  item: Item;
  word: string;
  topics: ReturnType<typeof useTopics>;
  close: () => void;
  saved: (word: string) => void;
}) {
  let dialog!: HTMLDialogElement;
  const [values, setValues] = createStore<WordValues>(() => ({
    ...wordValues(),
    word: props.word,
  }));
  const entry = createMemo(
    () =>
      lookupVocabulary(props.item.languageCode, props.word, requestSignal(15_000)).then(
        (result) => result.entry,
      ),
    { ssrSource: "client" },
  );
  const retry = () => refreshRequest(entry);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  onSettled(() => {
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  });
  async function save() {
    if (busy() || isPending(entry)) return;
    const existing = entry();
    const invalid = existing ? "" : wordError(values, props.item.languageCode);
    setError(invalid);
    if (invalid) return;
    setBusy(true);
    try {
      if (existing) {
        await linkVocabularyReference(existing.id, props.item.id);
        props.saved(existing.word);
      } else {
        const saved = await createVocabulary({
          word: values.word,
          topicIds: [...values.topicIds],
          itemId: props.item.id,
          languageCode: props.item.languageCode,
          reading: values.reading || null,
          meaning: values.meaning || null,
          note: values.note || null,
        });
        props.saved(saved.word);
      }
    } catch (cause) {
      if (!existing && cause instanceof ApiError && cause.code === "DUPLICATE_VOCABULARY") {
        retry();
      } else {
        setError(
          existing
            ? "Could not link the word. Try again."
            : "Could not save the word. Your edits are still here.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  const cancel = () => (
    <button type="button" class="ui-button" disabled={busy()} onClick={() => props.close()}>
      Cancel
    </button>
  );

  return (
    <dialog
      ref={dialog}
      class={["ui-dialog", styles.dialog]}
      aria-labelledby="reader-collect-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy()) props.close();
      }}
    >
      <h2 id="reader-collect-title">Add to Vocabulary</h2>
      <form
        class={styles.form}
        novalidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Errored
          fallback={
            <>
              <p role="alert" class={styles.error}>
                Could not check vocabulary.
              </p>
              <div class={styles.controls}>
                {cancel()}
                <button type="button" class="ui-button" onClick={retry}>
                  Retry lookup
                </button>
              </div>
            </>
          }
        >
          <Loading
            fallback={
              <>
                <p role="status">Checking vocabulary…</p>
                <div class={styles.controls}>{cancel()}</div>
              </>
            }
          >
            <Show
              when={entry()}
              fallback={
                <WordFields
                  language={props.item.languageCode}
                  values={values}
                  topics={props.topics}
                  readonlyWord
                  disabled={busy()}
                  change={(key, value) =>
                    setValues((draft) => {
                      draft[key] = value;
                    })
                  }
                />
              }
            >
              {(existing) => (
                <div>
                  <p>
                    <strong>Already in Vocabulary</strong>
                  </p>
                  <p class={styles.word} lang={props.item.languageCode}>
                    {existing().word}
                  </p>
                  <Show when={existing().reading}>
                    <p>{existing().reading}</p>
                  </Show>
                  <Show when={existing().meaning}>
                    <p>{existing().meaning}</p>
                  </Show>
                  <WordStatus status={existing().status} />
                </div>
              )}
            </Show>
            <Show when={error()}>
              <p role="alert" class={styles.error}>
                {error()}
              </p>
            </Show>
            <div class={styles.controls}>
              {cancel()}
              <button
                type="submit"
                class="ui-button ui-button--primary"
                disabled={busy() || isPending(entry)}
              >
                {busy() ? "Saving…" : entry() ? "Link to Article" : "Save Word"}
              </button>
            </div>
          </Loading>
        </Errored>
      </form>
    </dialog>
  );
}
