import { createEffect, createSignal, For, Show, onCleanup } from "solid-js";
import type { JSX } from "@solidjs/web";
import { listItems, listSeries, type Destination } from "../../api/client";
import { trimSearch, searchLimit } from "../listQuery";
import styles from "./Series.module.css";

export type Candidate = {
  id: string;
  title: string;
  status?: "draft" | "published";
  version: number;
};
type Results = { entries: Candidate[]; pages: number };

export default function Candidates(props: {
  language: Destination["languageCode"];
  items?: boolean;
  revision?: number;
  exclude?: string;
  render: (candidate: Candidate) => JSX.Element;
}) {
  const [search, setSearch] = createSignal("");
  const [q, setQuery] = createSignal("");
  const [page, setPage] = createSignal(1);
  const [retry, setRetry] = createSignal(0);
  const [result, setResult] = createSignal<Results>();
  const [failed, setFailed] = createSignal(false);
  let timer: number | undefined;
  onCleanup(() => window.clearTimeout(timer));
  createEffect(
    () =>
      [q(), page(), retry(), props.language, props.items, props.exclude, props.revision] as const,
    ([text, n, , language, items, exclude]) => {
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      setResult(undefined);
      setFailed(false);
      async function load() {
        const response = items
          ? await listItems(
              language,
              n,
              signal,
              new URLSearchParams({ standaloneOnly: "true", q: text }),
            )
          : await listSeries(language, n, text, signal);
        if (controller.signal.aborted) return;
        const pages = Math.max(1, Math.ceil(response.total / response.pageSize));
        if (n > pages) {
          setPage(pages);
          return;
        }
        const entries =
          "items" in response
            ? response.items.map(({ id, title, status, version }) => ({
                id,
                title: title?.trim() || "Untitled draft",
                status,
                version,
              }))
            : response.series.filter((s) => s.id !== exclude);
        setResult({ entries, pages });
      }
      void load().catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
      return () => controller.abort();
    },
  );
  return (
    <div class={styles.stack}>
      <input
        class="ui-input"
        type="search"
        autofocus
        aria-label="Search by title"
        placeholder="Search by title"
        value={search()}
        onInput={(e) => {
          const value = [...e.currentTarget.value].slice(0, searchLimit).join("");
          setSearch(value);
          window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            setQuery(trimSearch(value));
            setPage(1);
          }, 300);
        }}
      />
      <Show when={failed()}>
        <p role="alert">
          Could not load choices.{" "}
          <button type="button" class="ui-button" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </p>
      </Show>
      <Show
        when={result()}
        fallback={
          <Show when={!failed()}>
            <p role="status">Loading choices…</p>
          </Show>
        }
      >
        {(r) => (
          <>
            <div class={styles.choices}>
              <For
                each={r().entries}
                fallback={
                  <p>
                    {q() || r().pages > 1
                      ? "No matching choices on this page."
                      : props.items
                        ? "No standalone items in this language."
                        : "No other Series in this language."}
                  </p>
                }
              >
                {(candidate) => props.render(candidate)}
              </For>
            </div>
            <Show when={r().pages > 1}>
              <div class={styles.bar}>
                <button
                  type="button"
                  class="ui-button ui-button--compact"
                  disabled={page() === 1}
                  onClick={() => setPage((n) => n - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {page()} of {r().pages}
                </span>
                <button
                  type="button"
                  class="ui-button ui-button--compact"
                  disabled={page() >= r().pages}
                  onClick={() => setPage((n) => n + 1)}
                >
                  Next
                </button>
              </div>
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}
