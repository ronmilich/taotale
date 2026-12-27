import { ChevronDown, ChevronLeft, ChevronRight } from "@lucide/solid";
import { For, Show, createDeferred, createSignal, createUniqueId, isPending } from "solid-js";
import { listItems } from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import type { Language } from "../../preferences/storage";
import { createSelectionLookup } from "../selectionLookup";
import TopicDropdown from "../topics/TopicDropdown";
import { useTopics } from "../topics/TopicsProvider";
import { initialFilters, type Filters } from "./setup";
import styles from "./Practice.module.css";

function LibraryItems(props: {
  language: Language;
  selected: string[];
  change: (ids: string[]) => void;
}) {
  const id = createUniqueId();
  const selected = createSelectionLookup(() => props.selected);
  const [page, setPage] = createSignal(1);
  const items = createDeferred(
    () =>
      listItems(props.language, page(), requestSignal(15_000), new URLSearchParams()).catch(
        () => null,
      ),
    { loadingValue: undefined, ssrSource: "client" },
  );
  const loading = () => items() === undefined || isPending(items);
  function move(delta: number) {
    setPage((current) => current + delta);
  }
  return (
    <>
      <button type="button" class="ui-button" popovertarget={id}>
        Library items{props.selected.length ? ` (${props.selected.length})` : ""}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <section
        id={id}
        class={["ui-dropdown", styles.items]}
        popover="auto"
        aria-label="Library items"
      >
        <Show when={loading()}>
          <p role="status">Loading Library items…</p>
        </Show>
        <Show when={!loading() && items() === null}>
          <p role="alert">Could not load Library items.</p>
          <button type="button" class="ui-button" onClick={() => refreshRequest(items)}>
            Retry Library items
          </button>
        </Show>
        <Show when={items()}>
          {(result) => (
            <>
              <For each={result().items} fallback={<p>No Library items here.</p>}>
                {(item) => (
                  <label>
                    <input
                      type="checkbox"
                      checked={selected[item.id] === true}
                      onChange={(event) =>
                        props.change(
                          event.currentTarget.checked
                            ? [...props.selected, item.id]
                            : props.selected.filter((id) => id !== item.id),
                        )
                      }
                    />
                    <span lang={item.languageCode}>
                      {item.title || item.sourceText.slice(0, 60) || "Untitled"}
                    </span>
                  </label>
                )}
              </For>
              <Show when={result().page > 1 || result().pageSize < result().total}>
                <div class={styles.row}>
                  <button
                    type="button"
                    class="ui-button ui-button--icon"
                    aria-label="Previous Library items"
                    disabled={loading() || result().page <= 1}
                    onClick={() => move(-1)}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <span role="status">Page {result().page}</span>
                  <button
                    type="button"
                    class="ui-button ui-button--icon"
                    aria-label="Next Library items"
                    disabled={loading() || result().page * result().pageSize >= result().total}
                    onClick={() => move(1)}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </Show>
            </>
          )}
        </Show>
      </section>
    </>
  );
}

export default function CustomFilters(props: {
  language: Language;
  value: Filters;
  invalid: boolean;
  change: (patch: Partial<Filters>) => void;
}) {
  const topics = useTopics();
  return (
    <section aria-label="Custom filters" class={styles.filters}>
      <div class={styles.row}>
        <h2>Filters</h2>
        <button
          type="button"
          class="ui-button ui-button--text ui-button--compact"
          onClick={() => props.change(initialFilters())}
        >
          Reset filters
        </button>
      </div>
      <div class={styles.fields}>
        <div class="ui-field">
          <label class="ui-label" for="practice-status">
            Status
          </label>
          <select
            id="practice-status"
            class="ui-select"
            value={props.value.status}
            onChange={(event) =>
              props.change({ status: event.currentTarget.value as Filters["status"] })
            }
          >
            <option value="LEARNING">Learning</option>
            <option value="ACQUIRED">Acquired</option>
            <option value="ALL">All</option>
          </select>
        </div>
        <div class="ui-field">
          <span class="ui-label">Sources</span>
          <div class={styles.actions}>
            <TopicDropdown
              label="Topics"
              topics={topics}
              selected={props.value.topicIds}
              change={(topicIds) => props.change({ topicIds })}
            />
            <Show when={props.language} keyed>
              {(language) => (
                <LibraryItems
                  language={language}
                  selected={props.value.libraryItemIds}
                  change={(libraryItemIds) => props.change({ libraryItemIds })}
                />
              )}
            </Show>
          </div>
        </div>
        <label class="ui-field">
          <span class="ui-label">Minimum previous failures</span>
          <input
            class="ui-input"
            inputmode="numeric"
            placeholder="Any"
            value={props.value.failures}
            aria-invalid={props.invalid ? "true" : "false"}
            aria-describedby="failure-help"
            onInput={(event) => props.change({ failures: event.currentTarget.value })}
          />
        </label>
      </div>
      <p id="failure-help" class={styles.hint}>
        Only first attempts rated Again count, separately for each direction.
      </p>
      <Show when={props.invalid}>
        <p role="alert">Enter a positive whole number or leave the field blank.</p>
      </Show>
    </section>
  );
}
