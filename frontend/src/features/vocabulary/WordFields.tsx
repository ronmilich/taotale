import type { JSX } from "@solidjs/web";
import { For, Show, createUniqueId } from "solid-js";
import TopicChoices from "../topics/TopicChoices";
import TopicDropdown from "../topics/TopicDropdown";
import type { useTopics } from "../topics/TopicsProvider";
import { metadata, readingLabel, topicLimit, type WordValues } from "./words";
import styles from "./Vocabulary.module.css";
import { WordTopics } from "./WordBadges";

export default function WordFields(props: {
  language: string;
  values: WordValues;
  topics: ReturnType<typeof useTopics>;
  readonlyWord?: boolean;
  statusField?: JSX.Element;
  searchableTopics?: boolean;
  disabled: boolean;
  change: <K extends keyof WordValues>(key: K, value: WordValues[K]) => void;
}) {
  const id = createUniqueId();

  return (
    <fieldset
      class={["ui-fieldset", styles.fields, { [styles.panelFields]: props.searchableTopics }]}
      disabled={props.disabled}
    >
      <div class="ui-field">
        <label
          class={["ui-label", { "ui-label--muted": props.searchableTopics }]}
          for={`${id}-word`}
        >
          Word or phrase
        </label>
        <textarea
          class="ui-input"
          id={`${id}-word`}
          lang={props.language}
          rows={Math.min(4, props.values.word.split("\n").length)}
          value={props.values.word}
          readonly={props.readonlyWord}
          required
          onInput={(event) => props.change("word", event.currentTarget.value)}
        />
      </div>
      <div class={styles.fieldGrid}>
        <For each={metadata}>
          {({ name, label }) => (
            <>
              <Show when={name === "note"}>{props.statusField}</Show>
              <div class="ui-field">
                <label
                  class={["ui-label", { "ui-label--muted": props.searchableTopics }]}
                  for={`${id}-${name}`}
                >
                  {name === "reading" ? readingLabel(props.language) : label}
                </label>
                <Show
                  when={name === "note" || name === "meaning"}
                  fallback={
                    <input
                      class="ui-input"
                      id={`${id}-${name}`}
                      value={props.values[name]}
                      onInput={(event) => props.change(name, event.currentTarget.value)}
                    />
                  }
                >
                  <textarea
                    class="ui-input"
                    id={`${id}-${name}`}
                    rows={2}
                    value={props.values[name]}
                    onInput={(event) => props.change(name, event.currentTarget.value)}
                  />
                </Show>
              </div>
            </>
          )}
        </For>
      </div>
      <Show
        when={props.searchableTopics}
        fallback={
          <fieldset class="ui-fieldset ui-fieldset--outlined">
            <legend class="ui-label">Topics</legend>
            <Show when={props.topics.failed()}>
              <p role="alert">Could not load Topics.</p>
              <button type="button" class="ui-button" onClick={() => void props.topics.reload()}>
                Retry topics
              </button>
            </Show>
            <Show when={!props.topics.items() && !props.topics.failed()}>
              <p role="status">Loading Topics…</p>
            </Show>
            <TopicChoices
              topics={props.topics.items()}
              selected={props.values.topicIds}
              limit={topicLimit}
              change={(ids) => props.change("topicIds", ids)}
            />
          </fieldset>
        }
      >
        <div class="ui-field">
          <WordTopics ids={props.values.topicIds} topics={props.topics.items()} />
          <div>
            <TopicDropdown
              label="Choose topics"
              topics={props.topics}
              limit={topicLimit}
              searchable
              selected={props.values.topicIds}
              change={(ids) => props.change("topicIds", ids)}
            />
          </div>
        </div>
      </Show>
    </fieldset>
  );
}
