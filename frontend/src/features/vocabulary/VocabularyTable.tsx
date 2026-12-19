import { ChevronRight } from "@lucide/solid";
import { For, Show, createEffect } from "solid-js";
import type { Topic, VocabularyEntry, VocabularyStatus } from "../../api/client";
import { createSelectionLookup } from "../selectionLookup";
import styles from "./Vocabulary.module.css";
import { WordStatus, WordTopics } from "./WordBadges";
import { readingLabel } from "./words";

export default function VocabularyTable(props: {
  language: string;
  words: VocabularyEntry[];
  wordStatus: (word: VocabularyEntry) => VocabularyStatus;
  topics?: Topic[];
  selected: string[];
  activeId?: string;
  disabled: boolean;
  changeSelection: (ids: string[]) => void;
  open: (id: string) => void;
}) {
  let selectAll!: HTMLInputElement;
  const selected = createSelectionLookup(() => props.selected);
  const all = () => props.selected.length === props.words.length && props.words.length > 0;
  createEffect(
    () => props.selected.length > 0 && !all(),
    (some) => {
      selectAll.indeterminate = some;
    },
  );
  return (
    <table class={styles.table} aria-label="Vocabulary entries">
      <thead>
        <tr>
          <th scope="col">
            <input
              ref={selectAll}
              type="checkbox"
              aria-label="Select all words on this page"
              disabled={props.disabled}
              checked={all()}
              onChange={(event) =>
                props.changeSelection(
                  event.currentTarget.checked ? props.words.map((word) => word.id) : [],
                )
              }
            />
          </th>
          <th scope="col">Word / {readingLabel(props.language)}</th>
          <th scope="col">Meaning / Topics</th>
          <th scope="col">Status</th>
          <th scope="col">
            <span class={styles.srOnly}>Details</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <For each={props.words} keyed={(word) => word.id}>
          {(word) => {
            const checked = () => selected[word().id] === true;
            return (
              <tr
                data-selected={checked() ? "true" : undefined}
                data-active={props.activeId === word().id ? "true" : undefined}
                onClick={(event) => {
                  if (!props.disabled && !(event.target as HTMLElement).closest("input, button"))
                    props.open(word().id);
                }}
              >
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Select ${word().word}`}
                    checked={checked()}
                    disabled={props.disabled}
                    onChange={(event) =>
                      props.changeSelection(
                        event.currentTarget.checked
                          ? [...props.selected, word().id]
                          : props.selected.filter((id) => id !== word().id),
                      )
                    }
                  />
                </td>
                <th scope="row">
                  <button
                    type="button"
                    class={["ui-button ui-button--text", styles.wordLink, styles.word]}
                    lang={word().languageCode}
                    aria-expanded={props.activeId === word().id ? "true" : "false"}
                    disabled={props.disabled}
                    onClick={() => props.open(word().id)}
                  >
                    {word().word}
                  </button>
                  <Show when={word().reading}>
                    <span class={styles.rowReading}>{word().reading}</span>
                  </Show>
                </th>
                <td>
                  <span class={styles.meaning} title={word().meaning ?? undefined}>
                    {word().meaning || "—"}
                  </span>
                  <Show when={word().topicIds.length}>
                    <WordTopics ids={word().topicIds} topics={props.topics} />
                  </Show>
                </td>
                <td>
                  <WordStatus status={props.wordStatus(word())} />
                </td>
                <td>
                  <ChevronRight size={15} aria-hidden="true" />
                </td>
              </tr>
            );
          }}
        </For>
      </tbody>
    </table>
  );
}
