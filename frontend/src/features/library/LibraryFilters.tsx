import { ArrowDownWideNarrow, Search, Star, Tag, X } from "@lucide/solid";
import { For, Show, createMemo } from "solid-js";
import TopicDropdown from "../topics/TopicDropdown";
import type { useTopics } from "../topics/TopicsProvider";
import styles from "./Library.module.css";

const selectFilters = [
  {
    name: "type",
    label: "Content type",
    options: [
      ["", "All"],
      ["items", "Items"],
      ["series", "Series"],
    ],
  },
  {
    name: "difficulty",
    label: "Difficulty",
    options: [
      ["", "Difficulty"],
      ["unspecified", "Unspecified"],
      ["beginner", "Beginner"],
      ["intermediate", "Intermediate"],
      ["advanced", "Advanced"],
    ],
  },
  {
    name: "status",
    label: "Status",
    options: [
      ["", "Availability"],
      ["draft", "Has drafts"],
      ["published", "Has published content"],
    ],
  },
  {
    name: "readingStatus",
    label: "Reading status",
    options: [
      ["", "Reading status"],
      ["new", "Not started"],
      ["in_progress", "In progress"],
      ["completed", "Completed"],
    ],
  },
] as const;

const sortOptions = [
  ["", "Newest"],
  ["oldest", "Oldest"],
  ["title_asc", "Title A–Z"],
  ["title_desc", "Title Z–A"],
] as const;

type FilterChip =
  | {
      filter: "q" | "difficulty" | "status" | "favoritesOnly" | "type" | "readingStatus";
      label: string;
    }
  | { filter: "topics"; label: string; topicId: string };

export default function LibraryFilters(props: {
  search: string;
  filters: URLSearchParams;
  topics: ReturnType<typeof useTopics>;
  searchInput: (value: string) => string;
  change: (key: string, value: string) => void;
  clear: () => void;
}) {
  const selectedTopics = createMemo(() => props.filters.get("topics")?.split(",") ?? []);
  const chips = createMemo(() => {
    const chips: FilterChip[] = [];
    const query = props.filters.get("q");
    if (query) chips.push({ label: `“${query}”`, filter: "q" });
    for (const { name, options } of selectFilters) {
      const value = props.filters.get(name);
      const option = options.find(([id]) => id === value);
      if (option) chips.push({ label: option[1], filter: name });
    }
    for (const id of selectedTopics()) {
      chips.push({
        label: props.topics.items()?.find((topic) => topic.id === id)?.name ?? "Topic",
        filter: "topics",
        topicId: id,
      });
    }
    if (props.filters.has("favoritesOnly")) {
      chips.push({ label: "Favorites", filter: "favoritesOnly" });
    }
    return chips;
  });

  function removeChip(chip: FilterChip) {
    const remaining =
      chip.filter === "topics"
        ? selectedTopics()
            .filter((id) => id !== chip.topicId)
            .join(",")
        : "";
    props.change(chip.filter, remaining);
  }

  return (
    <section class={styles.filters} aria-label="Library filters">
      <div class={styles.filterRow}>
        <div class={["ui-search", styles.searchField]}>
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search titles"
            placeholder="Search titles…"
            value={props.search}
            onInput={(event) => {
              const input = event.currentTarget;
              const bounded = props.searchInput(input.value);
              if (bounded !== input.value) input.value = bounded;
            }}
          />
        </div>
        <div class={styles.topicFilter}>
          <Tag size={16} aria-hidden="true" />
          <TopicDropdown
            label="Topics"
            topics={props.topics}
            selected={selectedTopics()}
            change={(ids) => props.change("topics", ids.join(","))}
          />
        </div>
        <For each={selectFilters}>
          {({ name, label, options }) => (
            <select
              class="ui-select"
              aria-label={label}
              onChange={(event) => props.change(name, event.currentTarget.value)}
            >
              <For each={options}>
                {([value, text]) => (
                  <option value={value} selected={(props.filters.get(name) ?? "") === value}>
                    {text}
                  </option>
                )}
              </For>
            </select>
          )}
        </For>
        <label class={styles.favoriteFilter}>
          <input
            type="checkbox"
            aria-label="Favorites only"
            checked={props.filters.has("favoritesOnly")}
            onChange={(event) =>
              props.change("favoritesOnly", event.currentTarget.checked ? "true" : "")
            }
          />
          <Star size={17} aria-hidden="true" />
          Favorites
        </label>
        <div class={styles.sortFilter}>
          <ArrowDownWideNarrow size={17} aria-hidden="true" />
          <select
            class="ui-select"
            aria-label="Sort"
            onChange={(event) => props.change("sort", event.currentTarget.value)}
          >
            <For each={sortOptions}>
              {([value, text]) => (
                <option value={value} selected={(props.filters.get("sort") ?? "") === value}>
                  {text}
                </option>
              )}
            </For>
          </select>
        </div>
      </div>
      <Show when={chips().length}>
        <div class={styles.activeFilters} role="group" aria-label="Active filters">
          <span>Active filters</span>
          <For
            each={chips()}
            keyed={(chip) => (chip.filter === "topics" ? `topics:${chip.topicId}` : chip.filter)}
          >
            {(chip) => (
              <button
                type="button"
                class={["ui-button ui-button--text", styles.filterChip]}
                aria-label={`Remove filter ${chip().label}`}
                onClick={() => removeChip(chip())}
              >
                <span>{chip().label}</span>
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </For>
          <button
            type="button"
            class={["ui-button ui-button--text", styles.clearFilters]}
            onClick={() => props.clear()}
          >
            Clear all
          </button>
        </div>
      </Show>
    </section>
  );
}
