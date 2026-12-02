import { Search } from "@lucide/solid";
import { For, Show, createUniqueId } from "solid-js";
import type { VocabularyStats, VocabularyStatus } from "../../api/client";
import TopicDropdown from "../topics/TopicDropdown";
import type { useTopics } from "../topics/TopicsProvider";
import { sorts } from "./query";
import styles from "./Vocabulary.module.css";
import { readingLabel, statusLabel, statuses, topicLimit } from "./words";

export function VocabularyStatusFilters(props: {
  status: string | null;
  stats?: VocabularyStats;
  change: (status: string) => void;
}) {
  const options = ["", ...statuses] as const;
  const count = (status: VocabularyStatus | "") =>
    props.stats?.[status ? (status === "LEARNING" ? "learning" : "acquired") : "total"];
  return (
    <nav class={styles.statusFilters} aria-label="Filter by status">
      <div class={styles.statusTabs}>
        <For each={options}>
          {(status) => (
            <button
              type="button"
              class="ui-button ui-button--quiet"
              aria-pressed={status === (props.status ?? "") ? "true" : "false"}
              onClick={() => props.change(status)}
            >
              {status ? statusLabel[status] : "All words"}
              <Show when={count(status) !== undefined}>
                <span>{count(status)}</span>
              </Show>
            </button>
          )}
        </For>
      </div>
      <Show when={props.stats}>
        {(stats) => (
          <p class={styles.muted}>
            {stats().referencedTexts} referenced {stats().referencedTexts === 1 ? "text" : "texts"}
          </p>
        )}
      </Show>
    </nav>
  );
}

export default function VocabularyFilters(props: {
  language: string;
  filters: URLSearchParams;
  search: string;
  searchInput: (value: string) => string;
  change: (key: string, value: string) => void;
  clear: () => void;
  topics: ReturnType<typeof useTopics>;
}) {
  const id = createUniqueId();
  const selectedTopics = () => props.filters.get("topics")?.split(",") ?? [];
  return (
    <div class={styles.filters}>
      <div class={["ui-search", styles.search]}>
        <Search size={17} aria-hidden="true" />
        <input
          aria-label="Search vocabulary"
          type="search"
          value={props.search}
          placeholder={`Word, ${readingLabel(props.language).toLowerCase()}, or meaning`}
          onInput={(event) => {
            event.currentTarget.value = props.searchInput(event.currentTarget.value);
          }}
        />
      </div>
      <TopicDropdown
        label="Topics"
        topics={props.topics}
        selected={selectedTopics()}
        limit={topicLimit}
        searchable
        change={(ids) => props.change("topics", ids.join(","))}
      />
      <select
        class="ui-select"
        id={`${id}-sort`}
        aria-label="Sort by"
        value={props.filters.get("sort") ?? ""}
        onChange={(event) => props.change("sort", event.currentTarget.value)}
      >
        <For each={sorts}>
          {(option) => (
            <option
              value={option.value}
              selected={(props.filters.get("sort") ?? "") === option.value}
            >
              {option.label}
            </option>
          )}
        </For>
      </select>
      <Show when={props.filters.size || props.search}>
        <button type="button" class="ui-button" onClick={() => props.clear()}>
          Clear filters
        </button>
      </Show>
    </div>
  );
}
