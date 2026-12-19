import { For, Show, createMemo, createSignal } from "solid-js";
import type { VocabularyImportPreview } from "../../api/client";
import { createSelectionLookup } from "../selectionLookup";
import TopicChoices from "../topics/TopicChoices";
import { useTopics } from "../topics/TopicsProvider";
import { readingLabel, topicLimit } from "../vocabulary/words";
import {
  defaultSelection,
  entryValues,
  exceedsTopicLimit,
  selectRow,
  type ReviewRow,
} from "./review";
import styles from "./Import.module.css";

type Filter = "all" | "new" | "duplicate" | "internal" | "invalid";
const filters: [Filter, string][] = [
  ["all", "All rows"],
  ["new", "New"],
  ["duplicate", "Existing duplicates"],
  ["internal", "Internal duplicates"],
  ["invalid", "Invalid"],
];

function canSelect(row: ReviewRow) {
  return row.classification !== "INVALID";
}

function matchesFilter(row: ReviewRow, filter: Filter) {
  switch (filter) {
    case "new":
      return canSelect(row) && !row.duplicate;
    case "duplicate":
      return Boolean(row.duplicate);
    case "internal":
      return Boolean(row.collisionGroup);
    case "invalid":
      return !canSelect(row);
    default:
      return true;
  }
}

const incoming = (value: unknown) =>
  value === undefined
    ? "Omitted"
    : value === null
      ? "Clear"
      : typeof value === "string"
        ? value || "Empty string"
        : "Invalid value";

export default function ImportReview(props: {
  preview: VocabularyImportPreview;
  entries: string[];
  selected: number[];
  selection: (ids: number[]) => void;
  topicIds: string[];
  changeTopics: (ids: string[]) => void;
  append: boolean;
  changeAppend: (value: boolean) => void;
  edit: (id: number, opener: HTMLButtonElement) => void;
}) {
  const [query, setQuery] = createSignal("");
  const [filter, setFilter] = createSignal<Filter>("all");
  const [topicQuery, setTopicQuery] = createSignal("");
  const topics = useTopics();
  const choices = () =>
    topics
      .items()
      ?.filter(({ name }) => name.toLowerCase().includes(topicQuery().trim().toLowerCase()));
  const values = createMemo(() => props.entries.map(entryValues));
  const selected = createSelectionLookup(() => props.selected);
  const visible = createMemo(() => {
    const target = query().trim().toLowerCase();
    return props.preview.rows.filter((row) => {
      if (!matchesFilter(row, filter())) return false;
      const raw = values()[row.rowId];
      return (
        !target ||
        [
          raw.word,
          raw.reading,
          raw.meaning,
          raw.note,
          row.duplicate?.entry.word,
          row.duplicate?.entry.meaning,
          row.duplicate?.entry.reading,
        ].some((value) => typeof value === "string" && value.toLowerCase().includes(target))
      );
    });
  });
  const creates = createMemo(
    () => props.selected.filter((id) => !props.preview.rows[id]?.duplicate).length,
  );
  const updates = () => props.selected.length - creates();
  const topicOverflow = () =>
    exceedsTopicLimit(props.preview, props.selected, props.topicIds, props.append);
  function selectVisible(duplicates: boolean) {
    const rows = props.preview.rows;
    const eligible = visible().filter(
      (row) => canSelect(row) && Boolean(row.duplicate) === duplicates,
    );
    const selection = new Set(props.selected);
    const selectedKeys = new Set(props.selected.map((id) => rows[id]?.normalizedWordKey));
    for (const row of eligible) {
      if (selectedKeys.has(row.normalizedWordKey)) continue;
      selectedKeys.add(row.normalizedWordKey);
      selection.add(row.rowId);
    }
    props.selection([...selection]);
  }
  return (
    <div class={styles.review}>
      <p role="status" class={styles.counts}>
        {creates()} to create · {updates()} to update ·{" "}
        {props.preview.total - props.selected.length} to skip
      </p>
      <Show when={updates() > 0}>
        <p class={styles.current}>Selected updates can replace or clear existing metadata.</p>
      </Show>
      <div class={styles.filters}>
        <label class="ui-field">
          <span class="ui-label">Search rows</span>
          <input
            class="ui-input"
            type="search"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <label class="ui-field">
          <span class="ui-label">Show rows</span>
          <select
            class="ui-select"
            value={filter()}
            onChange={(event) => setFilter(event.currentTarget.value as Filter)}
          >
            <For each={filters}>{([value, label]) => <option value={value}>{label}</option>}</For>
          </select>
        </label>
      </div>
      <div class={styles.actions}>
        <button
          class="ui-button ui-button--compact"
          type="button"
          disabled={!visible().some((row) => canSelect(row) && !row.duplicate)}
          onClick={() => selectVisible(false)}
        >
          Select visible new rows
        </button>
        <button
          class="ui-button ui-button--compact"
          type="button"
          disabled={!visible().some((row) => canSelect(row) && row.duplicate)}
          onClick={() => selectVisible(true)}
        >
          Select visible updates
        </button>
        <button
          class="ui-button ui-button--compact"
          type="button"
          onClick={() => props.selection(defaultSelection(props.preview.rows))}
        >
          Reset selection
        </button>
        <button
          class="ui-button ui-button--compact"
          type="button"
          disabled={!props.selected.length}
          onClick={() => props.selection([])}
        >
          Clear selection
        </button>
      </div>
      <Show when={visible().length} fallback={<p role="status">No rows match the filters.</p>}>
        <div
          class={styles.tableViewport}
          tabindex="0"
          role="region"
          aria-label="Scrollable vocabulary rows"
        >
          <table class={styles.table} aria-label="Vocabulary review">
            <thead>
              <tr>
                <th scope="col">Select</th>
                <th scope="col">Word</th>
                <th scope="col">{readingLabel(props.preview.languageCode)}</th>
                <th scope="col">Meaning</th>
                <th scope="col">Action</th>
                <th scope="col">Edit</th>
              </tr>
            </thead>
            <tbody>
              <For each={visible()} keyed={(row) => row.rowId}>
                {(row) => {
                  const raw = () => values()[row().rowId];
                  const checked = () => selected[row().rowId] === true;
                  const invalid = () => !canSelect(row());
                  const duplicate = () => row().duplicate;
                  const description = () =>
                    duplicate() ? "Existing duplicate" : invalid() ? "" : "New";
                  return (
                    <tr>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select row ${row().rowId + 1}`}
                          checked={checked()}
                          disabled={invalid()}
                          onChange={(event) =>
                            props.selection(
                              selectRow(
                                props.preview.rows,
                                props.selected,
                                row(),
                                event.currentTarget.checked,
                              ),
                            )
                          }
                        />
                      </td>
                      <th scope="row">
                        <span lang={props.preview.languageCode}>
                          {typeof raw().word === "string" && raw().word
                            ? (raw().word as string)
                            : "No valid word"}
                        </span>
                        <small class={styles.current}>{description()}</small>
                        <Show when={row().collisionGroup}>
                          <small class={styles.current}>Internal duplicate group</small>
                        </Show>
                        <Show when={invalid()}>
                          <ul class={styles.issues}>
                            <For each={row().issues}>
                              {(issue) => (
                                <li>
                                  {issue.path} {issue.message}
                                </li>
                              )}
                            </For>
                          </ul>
                        </Show>
                      </th>
                      <td lang={props.preview.languageCode}>{incoming(raw().reading)}</td>
                      <td>{incoming(raw().meaning)}</td>
                      <td>
                        {invalid()
                          ? "Invalid"
                          : checked()
                            ? duplicate()
                              ? "Update"
                              : "Create"
                            : "Skip"}
                      </td>
                      <td>
                        <button
                          type="button"
                          class="ui-button ui-button--compact"
                          aria-label={`Edit row ${row().rowId + 1}`}
                          onClick={(event) => props.edit(row().rowId, event.currentTarget)}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                }}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
      <details class={styles.topics}>
        <summary>Batch Topics ({props.topicIds.length} selected)</summary>
        <p>Apply selected Topics to new words in this batch.</p>
        <Show when={topics.failed()}>
          <button type="button" class="ui-button" onClick={() => topics.reload()}>
            Retry loading Topics
          </button>
        </Show>
        <Show
          when={topics.items()}
          fallback={
            <Show when={!topics.failed()}>
              <p role="status">Loading Topics…</p>
            </Show>
          }
        >
          <label class="ui-field">
            <span class="ui-label">Search Topics</span>
            <input
              class="ui-input"
              type="search"
              value={topicQuery()}
              onInput={(event) => setTopicQuery(event.currentTarget.value)}
            />
          </label>
          <Show when={choices()?.length} fallback={<p role="status">No matching Topics.</p>}>
            <TopicChoices
              topics={choices()}
              selected={props.topicIds}
              change={props.changeTopics}
              limit={topicLimit}
              chips
            />
          </Show>
        </Show>
        <label class={styles.append}>
          <input
            type="checkbox"
            checked={props.append}
            onChange={(event) => props.changeAppend(event.currentTarget.checked)}
          />{" "}
          Also add these Topics to selected existing words
        </label>
        <Show when={topicOverflow()}>
          <p role="alert">
            A selected update would exceed 10 Topics. Reduce the batch Topics or change the row
            selection.
          </p>
        </Show>
      </details>
    </div>
  );
}
