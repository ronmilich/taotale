import { LibraryBig, RefreshCw, Search, X } from "@lucide/solid";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import {
  getItemVocabulary,
  patchVocabulary,
  syncItemVocabulary,
  type Item,
  type ItemVocabulary,
  type ItemVocabularyEntry,
} from "../../api/client";
import controls from "../../components/Controls.module.css";
import { usePreferences } from "../../preferences/Preferences";
import { vocabularyDisplays, type VocabularyDisplay } from "../../preferences/storage";
import type { useTopics } from "../topics/topics";
import styles from "../vocabulary/Vocabulary.module.css";
import { otherStatus, statusLabel, useVocabularyChanges } from "../vocabulary/words";
import CollectVocabulary from "./CollectVocabulary";
import readerStyles from "./ReaderArticle.module.css";
import type { TranscriptSelection } from "./selection";

export default function ReaderVocabulary(props: {
  item: Item;
  id: string;
  open: boolean;
  close: () => void;
  collection?: TranscriptSelection;
  closeCollection: () => void;
  topics: ReturnType<typeof useTopics>;
  highlights: (view: ItemVocabulary | undefined, display: VocabularyDisplay) => void;
}) {
  const preferences = usePreferences();
  const [search, setSearch] = createSignal("");
  const [refresh, setRefresh] = createSignal(0);
  const [view, setView] = createSignal<ItemVocabulary>();
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [pending, setPending] = createSignal<string>();
  const [syncing, setSyncing] = createSignal(false);
  const display = () => preferences.reader().vocabularyDisplay;
  const broadcast = useVocabularyChanges((language) => {
    if (language === props.item.languageCode) setRefresh((number) => number + 1);
  });
  const supportsMatching = () => props.item.automaticVocabularyMatching === true;
  const shouldLoad = createMemo(() => props.open || supportsMatching());
  const rows = createMemo(() =>
    view()?.items.filter(
      (entry) => entry.reference.manualLinked || (supportsMatching() && entry.reference.autoLinked),
    ),
  );
  const visible = createMemo(() => {
    const filter = display();
    const query = search().trim().toLowerCase();
    return rows()?.filter(
      ({ status, word, reading, meaning }) =>
        (filter === "both" || status.toLowerCase() === filter) &&
        (!query || [word, reading, meaning].some((field) => field?.toLowerCase().includes(query))),
    );
  });

  createEffect(
    () => [shouldLoad(), props.item.id, refresh()] as const,
    ([enabled, itemId]) => {
      if (!enabled) return;
      const controller = new AbortController();
      setLoading(true);
      setFailed(false);
      getItemVocabulary(
        itemId,
        AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      ).then(
        (projection) => {
          if (controller.signal.aborted) return;
          setView(projection);
          setLoading(false);
        },
        () => {
          if (controller.signal.aborted) return;
          setFailed(true);
          setLoading(false);
        },
      );
      return () => controller.abort();
    },
  );

  createEffect(
    () => [view(), display()] as const,
    ([projection, filter]) => {
      props.highlights(projection, filter);
    },
  );

  function changed() {
    setRefresh((number) => number + 1);
    broadcast(props.item.languageCode);
  }

  async function toggleStatus(entry: ItemVocabularyEntry) {
    if (pending() || syncing()) return;
    setPending(entry.id);
    try {
      const saved = await patchVocabulary(entry.id, { status: otherStatus(entry.status) });
      setView(
        (current) =>
          current && {
            ...current,
            items: current.items.map((row) => (row.id === entry.id ? { ...row, ...saved } : row)),
          },
      );
      changed();
    } catch {
      // Keep the last confirmed status available for retry.
    } finally {
      setPending(undefined);
    }
  }

  async function sync() {
    if (syncing() || pending()) return;
    setSyncing(true);
    try {
      await syncItemVocabulary(props.item.id);
      changed();
    } catch {
      // Keep the confirmed list available and re-enable Sync.
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <aside
        id={props.id}
        class={readerStyles.vocabularyPanel}
        aria-label="Article vocabulary"
        hidden={!props.open}
        tabindex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) props.close();
        }}
      >
        <Show when={props.open}>
          <header class={readerStyles.panelHeader}>
            <h2>Article vocabulary</h2>
            <div class={readerStyles.panelActions}>
              <Show when={supportsMatching()}>
                <button
                  type="button"
                  class={readerStyles.icon}
                  aria-label="Sync vocabulary"
                  title="Sync vocabulary"
                  aria-busy={syncing() ? "true" : undefined}
                  disabled={syncing() || Boolean(pending())}
                  onClick={() => void sync()}
                >
                  <RefreshCw size={17} aria-hidden="true" />
                </button>
              </Show>
              <a
                class={readerStyles.icon}
                href={`/vocabulary?languageCode=${props.item.languageCode}`}
                aria-label="Open Vocabulary"
                title="Open Vocabulary"
              >
                <LibraryBig size={17} aria-hidden="true" />
              </a>
              <button
                type="button"
                class={readerStyles.icon}
                aria-label="Close article vocabulary"
                title="Close article vocabulary"
                onClick={() => props.close()}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </header>
          <label class={readerStyles.wordSearch}>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search article vocabulary"
              placeholder="Search words…"
              value={search()}
              onInput={(event) => setSearch(event.currentTarget.value)}
            />
          </label>
          <div class={readerStyles.wordFilters} role="group" aria-label="Vocabulary status">
            <For each={vocabularyDisplays}>
              {(filter) => (
                <button
                  type="button"
                  aria-pressed={filter === display() ? "true" : "false"}
                  onClick={() => preferences.changeReader({ vocabularyDisplay: filter })}
                >
                  {filter === "both" ? "All" : filter === "learning" ? "Learning" : "Acquired"}
                </button>
              )}
            </For>
          </div>
          <div class={readerStyles.vocabularyContent}>
            <Show when={loading() && !rows()}>
              <p role="status">Loading linked words…</p>
            </Show>
            <Show when={failed()}>
              <div class={styles.entryActions}>
                <p role="alert" class={styles.error}>
                  Could not load linked words.
                </p>
                <button
                  type="button"
                  class={controls.secondary}
                  onClick={() => setRefresh((number) => number + 1)}
                >
                  Retry words
                </button>
              </div>
            </Show>
            <Show when={!visible()?.length && rows() && !loading()}>
              <p class={styles.muted}>
                {rows()?.length
                  ? search().trim()
                    ? "No linked words match your search."
                    : "No linked words match this display."
                  : "No words linked to this article yet."}
              </p>
            </Show>
            <ul class={readerStyles.vocabularyRows} aria-label="Linked words">
              <For each={visible()} keyed={(entry) => entry.id}>
                {(entry) => (
                  <li>
                    <span class={readerStyles.wordHeading} lang={props.item.languageCode}>
                      {entry().word}
                    </span>
                    <button
                      type="button"
                      class={readerStyles.wordStatus}
                      data-status={entry().status}
                      disabled={syncing() || Boolean(pending())}
                      aria-busy={pending() === entry().id ? "true" : undefined}
                      aria-label={`${statusLabel[entry().status]}: Mark ${entry().word} as ${statusLabel[otherStatus(entry().status)]}`}
                      title={`Mark as ${statusLabel[otherStatus(entry().status)]}`}
                      onClick={() => void toggleStatus(entry())}
                    >
                      {statusLabel[entry().status]}
                    </button>
                    <Show when={entry().reading}>
                      <p class={readerStyles.wordReading}>{entry().reading}</p>
                    </Show>
                    <Show when={entry().meaning}>
                      <p class={readerStyles.wordMeaning}>{entry().meaning}</p>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Show>
      </aside>
      <Show when={props.collection} keyed>
        {(snapshot) => (
          <CollectVocabulary
            item={props.item}
            word={snapshot.text}
            topics={props.topics}
            close={props.closeCollection}
            saved={() => {
              props.closeCollection();
              changed();
            }}
          />
        )}
      </Show>
    </>
  );
}
