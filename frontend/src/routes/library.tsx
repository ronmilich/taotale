import { LayoutGrid, List, Plus, ChevronDown } from "@lucide/solid";
import SeriesMetadataDialog from "../features/series/SeriesMetadataDialog";
import { Title } from "@solidjs/meta";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  Errored,
  For,
  Loading,
  Repeat,
  Show,
  action,
  createDeferred,
  createEffect,
  createMemo,
  createOptimisticStore,
  createSignal,
  isPending,
  onCleanup,
  refresh,
} from "solid-js";
import {
  ApiError,
  deleteItem,
  listLibrary,
  type LibraryItemSummary,
  type LibraryPage,
  type LearningLanguage,
} from "../api/client";
import { refreshRequest, requestSignal } from "../api/reactive";
import LibraryItemCard from "../features/library/LibraryItemCard";
import LibrarySeriesCard from "../features/library/LibrarySeriesCard";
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
  const [creating, setCreating] = createSignal(false);
  let menu!: HTMLDivElement;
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
  const hasFilters = () => [...filters().keys()].some((key) => key !== "sort");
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
    if (key === "q") setSearch(value);
    changeFilters(next);
  }

  function clearFilters() {
    setSearch("");
    changeFilters(new URLSearchParams());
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
  type PageResult = {
    input: NonNullable<ReturnType<typeof request>>;
    data: LibraryPage;
    stale?: boolean;
  };
  const items = createDeferred<PageResult | undefined>(
    (previous) => {
      const input = request();
      if (input) {
        return listLibrary(input.code, input.page, requestSignal(15_000), input.filters).then(
          (data) => ({ input, data }),
          (error) => {
            if (previous?.input === input) return { ...previous, stale: true };
            throw error;
          },
        );
      }
    },
    { ssrSource: "client" },
  );
  const [removals, setRemovals] = createOptimisticStore<Record<string, boolean>>({});
  const [failedRemovals, setFailedRemovals] = createSignal<{ language?: Language; ids: string[] }>(
    () => ({ language: language(), ids: [] }),
  );
  const visible = createMemo(() => {
    const result = items();
    if (!result || result.input.code !== language()) return;
    const { data } = result;
    const remaining = data.entries.filter(
      (entry) => entry.kind === "series" || !removals[entry.item.id],
    );
    return remaining.length === data.entries.length
      ? data
      : {
          ...data,
          entries: remaining,
          total: data.total - (data.entries.length - remaining.length),
        };
  });
  const loading = () => isPending(items);
  const reload = () => refreshRequest(items);
  const refreshList = () => refresh(items).catch(() => {});
  const maxPage = (result: LibraryPage) => Math.max(1, Math.ceil(result.total / result.pageSize));
  const returnTo = () => pageURL(language()!, filters(), page());

  const removeItem = action(function* (item: LibraryItemSummary, code: Language) {
    const id = item.id;
    setRemovals((state) => {
      state[id] = true;
    });
    try {
      yield deleteItem(id, item.series);
    } catch (cause) {
      if (!(cause instanceof ApiError && cause.code === "ITEM_NOT_FOUND")) {
        if (code === language()) {
          setFailedRemovals((current) => ({ ...current, ids: [...current.ids, id] }));
        }
        if (cause instanceof ApiError && cause.status === 409) yield refreshList();
        return;
      }
    }
    yield refreshList();
  });

  function remove(item: LibraryItemSummary) {
    const id = item.id;
    const code = language();
    if (!code || removals[id]) return;
    setFailedRemovals((current) => ({
      ...current,
      ids: current.ids.filter((failed) => failed !== id),
    }));
    void removeItem(item, code);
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
      <button type="button" class="ui-button" onClick={retry}>
        Retry
      </button>
    </div>
  );
  const placeholder = (
    <>
      <p role="status" class={styles.updating}>
        Loading articles…
      </p>
      <div class={styles.collection} aria-hidden="true">
        <Repeat count={4}>
          {() => (
            <div class={styles.skeleton}>
              <div class={styles.cover} />
            </div>
          )}
        </Repeat>
      </div>
    </>
  );

  return (
    <>
      <Title>Library · TaoTale</Title>
      <section
        class={styles.library}
        aria-labelledby="library-title"
        data-view={preferences.libraryView()}
      >
        <header class={styles.header}>
          <div>
            <h1 id="library-title">Library</h1>
            <p>Your collection of reading and listening materials.</p>
          </div>
          <div role="group" aria-label="Create" class={styles.create}>
            <a
              class={["ui-button ui-button--primary", styles.newArticle]}
              href="/create"
              state={language() ? JSON.stringify({ library: returnTo() }) : undefined}
            >
              <Plus size={18} aria-hidden="true" />
              New article
            </a>
            <button
              type="button"
              class="ui-button ui-button--primary ui-button--icon"
              popovertarget="create-menu"
              aria-label="More creation options"
              disabled={!language()}
            >
              <ChevronDown size={18} aria-hidden="true" />
            </button>
            <div ref={menu} id="create-menu" class="ui-dropdown ui-dropdown--menu" popover="auto">
              <a
                class="ui-button ui-button--quiet"
                href="/create"
                state={language() ? JSON.stringify({ library: returnTo() }) : undefined}
              >
                New Item
              </a>
              <button
                type="button"
                class="ui-button ui-button--quiet"
                onClick={() => {
                  menu.hidePopover();
                  setCreating(true);
                }}
              >
                New Series
              </button>
            </div>
          </div>
          <Show when={creating() && language()}>
            {(code) => (
              <SeriesMetadataDialog
                mode="create"
                languageCode={code()}
                close={() => setCreating(false)}
                saved={(series) =>
                  navigate("/series/" + series.id, { state: { library: returnTo() } })
                }
              />
            )}
          </Show>
        </header>
        <LibraryFilters
          search={search()}
          filters={filters()}
          topics={topics}
          searchInput={searchInput}
          change={changeFilter}
          clear={clearFilters}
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
                    <div class={styles.collectionHeader}>
                      <p>
                        {result().total} {result().total === 1 ? "result" : "results"}
                      </p>
                      <div class={styles.viewToggle} role="group" aria-label="Library view">
                        <button
                          type="button"
                          class="ui-button ui-button--quiet ui-button--compact ui-button--toggle"
                          aria-pressed={preferences.libraryView() === "grid" ? "true" : "false"}
                          onClick={() => preferences.changeLibraryView("grid")}
                        >
                          <LayoutGrid size={16} aria-hidden="true" />
                          Grid
                        </button>
                        <button
                          type="button"
                          class="ui-button ui-button--quiet ui-button--compact ui-button--toggle"
                          aria-pressed={preferences.libraryView() === "list" ? "true" : "false"}
                          onClick={() => preferences.changeLibraryView("list")}
                        >
                          <List size={17} aria-hidden="true" />
                          List
                        </button>
                      </div>
                    </div>
                    <Show when={loading()}>
                      <p role="status" class={styles.updating}>
                        Refreshing library…
                      </p>
                    </Show>
                    <Show when={items()?.stale}>
                      <div role="alert" class={styles.updating}>
                        Could not refresh the Library. Showing the previous results.
                        <button type="button" class="ui-button ui-button--text" onClick={reload}>
                          Retry
                        </button>
                      </div>
                    </Show>
                    <Show
                      when={result().entries.length}
                      fallback={
                        <Show when={!loading()}>
                          <div class={styles.state}>
                            <Show
                              when={hasFilters()}
                              fallback={
                                <>
                                  <h2>No saved articles in this language</h2>
                                  <a class="ui-button ui-button--primary" href="/create">
                                    Create New Item
                                  </a>
                                </>
                              }
                            >
                              <h2>No items match your filters</h2>
                            </Show>
                          </div>
                        </Show>
                      }
                    >
                      <div class={styles.collection} aria-busy={loading() ? "true" : undefined}>
                        <div class={styles.listHeader} aria-hidden="true">
                          <span>Title</span>
                          <span>Difficulty / Status</span>
                          <span>Topics</span>
                          <span>Details</span>
                          <span>Actions</span>
                        </div>
                        <For
                          each={result().entries}
                          keyed={(entry) =>
                            entry.kind === "item"
                              ? "item:" + entry.item.id
                              : "series:" + entry.series.id
                          }
                        >
                          {(entry) => {
                            const item = () => {
                              const current = entry();
                              return current.kind === "item" ? current.item : undefined;
                            };
                            const series = () => {
                              const current = entry();
                              return current.kind === "series" ? current.series : undefined;
                            };
                            return (
                              <Show
                                when={item()}
                                fallback={
                                  <LibrarySeriesCard
                                    series={series()!}
                                    refresh={refreshList}
                                    returnTo={returnTo()}
                                  />
                                }
                              >
                                {(record) => (
                                  <LibraryItemCard
                                    item={record()}
                                    returnTo={returnTo()}
                                    topics={topics.items()}
                                    remove={remove}
                                    deleteFailed={failedRemovals().ids.includes(record().id)}
                                    refresh={refreshList}
                                  />
                                )}
                              </Show>
                            );
                          }}
                        </For>
                      </div>
                    </Show>
                    <Show when={maxPage(result()) > 1}>
                      <nav class={styles.paging} aria-label="Library pages">
                        <Show when={result().page > 1}>
                          <a
                            class="ui-button"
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
                            class="ui-button"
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
