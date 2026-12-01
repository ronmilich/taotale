import { ChevronDown } from "@lucide/solid";
import { Show, createMemo, createSignal, createUniqueId } from "solid-js";
import controls from "../../components/Controls.module.css";
import TopicChoices from "./TopicChoices";
import styles from "./Topics.module.css";
import type { useTopics } from "./TopicsProvider";

export default function TopicDropdown(props: {
  label: string;
  topics: ReturnType<typeof useTopics>;
  selected: readonly string[];
  limit?: number;
  searchable?: boolean;
  change: (ids: string[]) => void;
}) {
  const id = createUniqueId();
  const [search, setSearch] = createSignal("");
  const choices = createMemo(() => {
    const query = search().trim().toLowerCase();
    return props.topics.items()?.filter((topic) => topic.name.toLowerCase().includes(query));
  });
  return (
    <>
      <button class={controls.secondary} type="button" popovertarget={id}>
        {props.label}
        {props.selected.length ? ` (${props.selected.length})` : ""}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <section id={id} class={styles.dropdown} popover="auto" aria-label={props.label}>
        <Show when={props.topics.failed()}>
          <p role="alert">Could not load Topics.</p>
          <button
            class={controls.secondary}
            type="button"
            onClick={() => void props.topics.reload()}
          >
            Retry topics
          </button>
        </Show>
        <Show when={!props.topics.items() && !props.topics.failed()}>
          <p role="status">Loading topics…</p>
        </Show>
        <Show when={props.searchable && props.topics.items()?.length}>
          <input
            class={styles.dropdownSearch}
            type="search"
            aria-label="Search topics"
            placeholder="Search topics"
            value={search()}
            onInput={(event) => setSearch(event.currentTarget.value)}
          />
          <Show when={!choices()?.length}>
            <p role="status">No topics match your search.</p>
          </Show>
        </Show>
        <TopicChoices
          topics={choices()}
          selected={props.selected}
          limit={props.limit}
          change={props.change}
        />
      </section>
    </>
  );
}
