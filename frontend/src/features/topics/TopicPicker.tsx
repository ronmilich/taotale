import { Show, createSignal } from "solid-js";
import TopicChoices from "./TopicChoices";
import TopicEditor from "./TopicEditor";
import styles from "./Topics.module.css";
import type { useTopics } from "./TopicsProvider";

export default function TopicPicker(props: {
  topics: ReturnType<typeof useTopics>;
  selected: readonly string[];
  change: (ids: string[]) => void;
}) {
  const [creating, setCreating] = createSignal(false);
  return (
    <fieldset class={["ui-fieldset ui-fieldset--outlined", styles.picker]}>
      <legend class="ui-label">Topics</legend>
      <Show when={props.topics.failed()}>
        <p role="alert">Could not load topics.</p>
        <button type="button" class="ui-button" onClick={() => void props.topics.reload()}>
          Retry topics
        </button>
      </Show>
      <Show when={!props.topics.items() && !props.topics.failed()}>
        <p role="status">Loading topics…</p>
      </Show>
      <TopicChoices
        topics={props.topics.items()}
        selected={props.selected}
        change={props.change}
        limit={10}
      />
      <p>{props.selected.length} of 10 selected</p>
      <Show
        when={creating()}
        fallback={
          <button
            type="button"
            class="ui-button"
            disabled={!props.topics.items() || props.selected.length >= 10}
            onClick={() => setCreating(true)}
          >
            Create topic
          </button>
        }
      >
        <TopicEditor
          cancel={() => setCreating(false)}
          saved={(topic) => {
            props.topics.save(topic);
            if (props.selected.length < 10) props.change([...props.selected, topic.id]);
            setCreating(false);
          }}
        />
      </Show>
    </fieldset>
  );
}
