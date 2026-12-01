import { Title } from "@solidjs/meta";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  Errored,
  For,
  Loading,
  Show,
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  isPending,
  onCleanup,
} from "solid-js";
import { listItems, type ItemPage, type LearningLanguage } from "../api/client";
import { refreshRequest, requestSignal } from "../api/reactive";
import controls from "../components/Controls.module.css";
import LibraryItemCard from "../features/library/LibraryItemCard";
import LibraryFilters from "../features/library/LibraryFilters";
import { readFilters, readPage, searchLimit } from "../features/library/filters";
import styles from "../features/library/Library.module.css";
import { useTopics } from "../features/topics/TopicsProvider";
import { usePreferences } from "../preferences/Preferences";

type Language = LearningLanguage["code"];

function pageURL(language: Language, filters: URLSearchParams, page = 1) {
  const query = new URLSearchParams([
    ["languageCode", language],
    ...filters,
    ["page", String(page)],
  ]);
  return `/library?${query}`;
}

export default function Library() {
  const location = useLocation();
  const navigate = useNavigate();
  const preferences = usePreferences();
  const topics = useTopics();
  const query = createMemo(() => new URLSearchParams(location.search));
  const requestedLanguage = createMemo(() => {
    const values = query().getAll("languageCode");
    if (values.length === 1) {
      return preferences.languages()?.find((entry) => entry.code === values[0])?.code;
    }
  });
  const language = createMemo(
    () =>
      requestedLanguage() ??
      preferences.languages()?.find((entry) => entry.code === preferences.language())?.code,
  );
  createEffect(requestedLanguage, (code) => {
    if (code) preferences.changeLanguage(code);
  });
  const filterKey = createMemo(() => readFilters(query()).toString());
  const filters = createMemo(() => new URLSearchParams(filterKey()));
  const page = createMemo(() => readPage(query()));
  const [search, setSearch] = createSignal(() => readFilters(query()).get("q") ?? "");
  let searchTimer: number | undefined;
  const cancelSearch = () => window.clearTimeout(searchTimer);
  onCleanup(cancelSearch);
  createEffect(() => location.search, cancelSearch);

  function changeFilters(next: URLSearchParams, replace = false) {
    cancelSearch();
    const code = language();
    const canonical = readFilters(next);
    if (code && canonical.toString() !== filterKey()) {
      navigate(pageURL(code, canonical), { replace, scroll: false });
    }
  }

  function changeFilter(key: string, value: string) {
    const next = new URLSearchParams(filters());
    next.set("q", search());
    next.set(key, value);
    changeFilters(next);
  }

  function searchInput(value: string) {
    const bounded = [...value].slice(0, searchLimit).join("");
    setSearch(bounded);
    cancelSearch();
    searchTimer = window.setTimeout(() => {
      const next = new URLSearchParams(filters());
      next.set("q", bounded);
      changeFilters(next, true);
    }, 300);
    return bounded;
  }
  const request = createMemo(() => {
    const code = language();
    if (code) return { code, page: page(), filters: filters() };
  });
  const items = createDeferred(
    () => {
      const input = request();
      if (input) {
        return listItems(input.code, input.page, requestSignal(), input.filters).then((data) => ({
          input,
          data,
        }));
      }
    },
    { ssrSource: "client" },
  );
  const [visible, setVisible] = createSignal<ItemPage | undefined>(() => {
    const result = items();
    return result?.input.code === language() ? result?.data : undefined;
  });
  const loading = () => isPending(items);
  const reload = () => refreshRequest(items);
  const maxPage = (result: ItemPage) => Math.max(1, Math.ceil(result.total / result.pageSize));

  function itemDeleted(id: string) {
    setVisible((current) =>
      current?.items.some((item) => item.id === id)
        ? {
            ...current,
            items: current.items.filter((item) => item.id !== id),
            total: current.total - 1,
          }
        : current,
    );
    reload();
  }

  createEffect(
    () => {
      const result = items();
      if (result && result.input === request() && result.input.page > maxPage(result.data)) {
        return pageURL(result.input.code, result.input.filters, maxPage(result.data));
      }
    },
    {
      effect: (url) => {
        if (url) navigate(url, { replace: true, scroll: false });
      },
      error: () => {}, // The list boundary displays the request error.
    },
  );

  createEffect(
    () => [language(), location.search, filterKey(), page()] as const,
    ([code, search, key, number]) => {
      if (!code) return;
      if (!search) return;
      const canonical = pageURL(code, new URLSearchParams(key), number);
      if (canonical !== `/library${search}`) {
        navigate(canonical, { replace: true, scroll: false });
      }
    },
  );

  const failure = (retry: () => void) => (
    <div class={styles.state}>
      <p role="alert">Could not load the Library. Your saved articles are still there.</p>
      <button type="button" class={controls.secondary} onClick={retry}>
        Retry
      </button>
    </div>
  );
  const placeholder = (
    <>
      <p role="status" class={styles.updating}>
        Loading articles…
      </p>
      <div class={styles.grid} aria-hidden="true">
        <For each={[1, 2, 3, 4]}>
          {() => (
            <div class={styles.skeleton}>
              <div class={styles.cover} />
            </div>
          )}
        </For>
      </div>
    </>
  );

  return (
    <>
      <Title>Library · TaoTale</Title>
      <section class={styles.library} aria-label="Saved articles">
        <LibraryFilters
          search={search()}
          filters={filters()}
          topics={topics}
          searchInput={searchInput}
          change={changeFilter}
        />
        <Show when={preferences.languageError()}>{failure(preferences.retryLanguages)}</Show>
        <Show when={!preferences.languages() && !preferences.languageError()}>{placeholder}</Show>
        <Show when={preferences.languages()?.length === 0}>
          <p class={styles.state}>No learning languages are enabled.</p>
        </Show>
        <Show when={language()}>
          <Errored fallback={() => failure(reload)}>
            <Loading fallback={placeholder}>
              <Show when={visible()} fallback={placeholder}>
                {(result) => (
                  <>
                    <Show when={loading()}>
                      <p role="status" class={styles.updating}>
                        Refreshing library…
                      </p>
                    </Show>
                    <Show
                      when={result().items.length}
                      fallback={
                        <Show when={!loading()}>
                          <div class={styles.state}>
                            <Show
                              when={
                                filters().has("q") ||
                                filters().has("status") ||
                                filters().has("difficulty") ||
                                filters().has("favoritesOnly") ||
                                filters().has("topics")
                              }
                              fallback={
                                <>
                                  <h2>No saved articles in this language</h2>
                                  <a class={controls.primary} href="/create">
                                    Create New Item
                                  </a>
                                </>
                              }
                            >
                              <h2>No items match your filters</h2>
                              <button
                                type="button"
                                class={controls.secondary}
                                onClick={() => changeFilters(new URLSearchParams())}
                              >
                                Clear filters
                              </button>
                            </Show>
                          </div>
                        </Show>
                      }
                    >
                      <div class={styles.grid} aria-busy={loading() ? "true" : undefined}>
                        <For each={result().items}>
                          {(item) => (
                            <LibraryItemCard
                              item={item}
                              topics={topics.items()}
                              deleted={itemDeleted}
                              favoriteChanged={() => {
                                if (filters().has("favoritesOnly")) reload();
                              }}
                            />
                          )}
                        </For>
                      </div>
                    </Show>
                    <Show when={maxPage(result()) > 1}>
                      <nav class={styles.paging} aria-label="Library pages">
                        <Show when={result().page > 1}>
                          <a
                            class={controls.secondary}
                            href={pageURL(language()!, filters(), result().page - 1)}
                          >
                            Previous
                          </a>
                        </Show>
                        <span>
                          Page {result().page} of {maxPage(result())}
                        </span>
                        <Show when={result().page < maxPage(result())}>
                          <a
                            class={controls.secondary}
                            href={pageURL(language()!, filters(), result().page + 1)}
                          >
                            Next
                          </a>
                        </Show>
                      </nav>
                    </Show>
                  </>
                )}
              </Show>
            </Loading>
          </Errored>
        </Show>
      </section>
    </>
  );
}
