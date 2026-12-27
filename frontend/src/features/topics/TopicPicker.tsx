import { Plus, Search } from "@lucide/solid";
import { Show, createEffect, createMemo, createSignal } from "solid-js";
import TopicChoices from "./TopicChoices";
import TopicEditor from "./TopicEditor";
import styles from "./Topics.module.css";
import type { useTopics } from "./TopicsProvider";

export default function TopicPicker(props: {
  topics: ReturnType<typeof useTopics>;
  selected: readonly string[];
  change: (ids: string[]) => void;
}) {
  const [creating, setCreating] = createSignal<symbol>();
  const [query, setQuery] = createSignal("");
  const searchable = () => (props.topics.items()?.length ?? 0) > 12;
  const choices = createMemo(() => {
    const text = searchable() ? query().trim().toLowerCase() : "";
    return props.topics.items()?.filter((topic) => topic.name.toLowerCase().includes(text));
  });
  let dialog!: HTMLDialogElement;
  createEffect(creating, (open) => {
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });
  return (
    <section class={styles.picker} aria-labelledby="draft-topics">
      <div class={styles.pickerHeader}>
        <h3 class="ui-label" id="draft-topics">
          Topics
        </h3>
        <p>{props.selected.length} / 10 selected</p>
      </div>
      <Show when={props.topics.failed()}>
        <p role="alert">Could not load topics.</p>
        <button type="button" class="ui-button" onClick={() => void props.topics.reload()}>
          Retry topics
        </button>
      </Show>
      <Show when={!props.topics.items() && !props.topics.failed()}>
        <p role="status">Loading topics…</p>
      </Show>
      <Show when={searchable()}>
        <div class={["ui-search", styles.pickerSearch]}>
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search topics"
            placeholder="Search topics"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        <Show when={!choices()?.length}>
          <p role="status">No matching topics.</p>
        </Show>
      </Show>
      <TopicChoices
        topics={choices()}
        selected={props.selected}
        change={props.change}
        limit={10}
        chips
      />
      <button
        type="button"
        class="ui-button ui-button--text ui-button--compact"
        disabled={!props.topics.items() || props.selected.length >= 10}
        onClick={() => setCreating(Symbol())}
      >
        <Plus size={15} aria-hidden="true" /> Create topic
      </button>
      <dialog
        class="ui-dialog"
        ref={dialog}
        aria-label="Create topic"
        onCancel={(event) => {
          event.preventDefault();
          setCreating(undefined);
        }}
      >
        <Show when={creating()} keyed>
          {(session) => (
            <TopicEditor
              cancel={() => setCreating(undefined)}
              saved={(topic) => {
                props.topics.save(topic);
                // Escape may have closed this editor or the user may have opened another.
                if (session !== creating()) return;
                if (props.selected.length < 10) props.change([...props.selected, topic.id]);
                setQuery("");
                setCreating(undefined);
              }}
            />
          )}
        </Show>
      </dialog>
    </section>
  );
}
