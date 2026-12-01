import { Plus } from "@lucide/solid";
import { Errored, For, Loading, Show, createDeferred, createSignal } from "solid-js";
import { listItems, type VocabularyDetail } from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import controls from "../../components/Controls.module.css";
import { searchLimit } from "../listQuery";
import styles from "./Vocabulary.module.css";

export default function VocabularyReferences(props: {
  entry: VocabularyDetail;
  disabled: boolean;
  link: (itemId: string) => Promise<boolean>;
}) {
  const [open, setOpen] = createSignal(false);
  async function link(itemId: string) {
    if (await props.link(itemId)) setOpen(false);
  }
  return (
    <section class={styles.references} aria-label="Article references">
      <div class={styles.header}>
        <h3>
          Linked texts <span class={styles.muted}>· {props.entry.references.length}</span>
        </h3>
        <button
          type="button"
          class={styles.textAction}
          aria-expanded={open() ? "true" : "false"}
          disabled={props.disabled}
          onClick={() => setOpen(!open())}
        >
          <Plus size={15} aria-hidden="true" />
          Link text
        </button>
      </div>
      <Show
        when={props.entry.references.length}
        fallback={<p class={styles.muted}>No linked texts yet.</p>}
      >
        <ul>
          <For each={props.entry.references}>
            {(reference) => (
              <li>
                <a href={`/items/${encodeURIComponent(reference.itemId)}`}>
                  {reference.title || "Untitled article"}
                </a>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={open()}>
        <ArticlePicker entry={props.entry} disabled={props.disabled} link={link} />
      </Show>
    </section>
  );
}

function ArticlePicker(props: {
  entry: VocabularyDetail;
  disabled: boolean;
  link: (itemId: string) => Promise<void>;
}) {
  const [query, setQuery] = createSignal({ text: "", page: 1 });
  const results = createDeferred(() => {
    const { text, page } = query();
    return listItems(
      props.entry.languageCode,
      page,
      requestSignal(15_000),
      new URLSearchParams({ status: "published", q: text.trim() }),
    );
  });
  const candidates = () =>
    results().items.filter((item) => !props.entry.references.some((ref) => ref.itemId === item.id));
  return (
    <div class={[styles.field, styles.articlePicker]}>
      <input
        type="search"
        aria-label="Search texts by title"
        placeholder="Search texts by title"
        value={query().text}
        onInput={(event) => {
          const text = [...event.currentTarget.value].slice(0, searchLimit).join("");
          event.currentTarget.value = text;
          setQuery({ text, page: 1 });
        }}
      />
      <Errored
        fallback={() => (
          <div class={styles.controls}>
            <p role="alert" class={styles.error}>
              Could not load texts.
            </p>
            <button
              type="button"
              class={controls.secondary}
              onClick={() => refreshRequest(results)}
            >
              Retry
            </button>
          </div>
        )}
      >
        <Loading fallback={<p role="status">Loading texts…</p>}>
          <Show
            when={candidates().length}
            fallback={<p class={styles.muted}>No linkable texts on this page.</p>}
          >
            <ul>
              <For each={candidates()}>
                {(item) => (
                  <li>
                    <button
                      type="button"
                      class={styles.textAction}
                      disabled={props.disabled}
                      onClick={() => void props.link(item.id)}
                    >
                      {item.title || "Untitled article"}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={results().total > results().pageSize}>
            <div class={styles.controls}>
              <button
                type="button"
                class={controls.secondary}
                disabled={results().page <= 1}
                onClick={() => setQuery((current) => ({ ...current, page: current.page - 1 }))}
              >
                Previous texts
              </button>
              <button
                type="button"
                class={controls.secondary}
                disabled={results().page * results().pageSize >= results().total}
                onClick={() => setQuery((current) => ({ ...current, page: current.page + 1 }))}
              >
                Next texts
              </button>
            </div>
          </Show>
        </Loading>
      </Errored>
    </div>
  );
}
