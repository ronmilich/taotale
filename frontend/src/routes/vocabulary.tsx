import { ChevronLeft, ChevronRight, Layers, Plus } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import { useBeforeLeave, useLocation, useNavigate } from "@solidjs/router";
import {
  Errored,
  Loading,
  Show,
  action,
  createDeferred,
  createEffect,
  createMemo,
  createOptimistic,
  createSignal,
  createStore,
  isPending,
  onCleanup,
  refresh,
} from "solid-js";
import {
  ApiError,
  bulkVocabulary,
  getVocabulary,
  getVocabularyStats,
  listVocabulary,
  type VocabularyBulk,
  type VocabularyEntry,
  type VocabularyPage,
} from "../api/client";
import { refreshRequest, requestSignal } from "../api/reactive";
import { readPage, searchLimit, single } from "../features/listQuery";
import { useTopics } from "../features/topics/TopicsProvider";
import { vocabularyFilters, vocabularyURL } from "../features/vocabulary/query";
import VocabularyFilters, {
  VocabularyStatusFilters,
} from "../features/vocabulary/VocabularyFilters";
import VocabularyTable from "../features/vocabulary/VocabularyTable";
import VocabularyWordEditor, { type PanelGuard } from "../features/vocabulary/VocabularyWordEditor";
import styles from "../features/vocabulary/Vocabulary.module.css";
import { statusLabel, useVocabularyChanges } from "../features/vocabulary/words";
import { usePreferences } from "../preferences/Preferences";
import type { Language } from "../preferences/storage";

export default function Vocabulary() {
  const location = useLocation();
  const navigate = useNavigate();
  const preferences = usePreferences();
  const topics = useTopics();
  const query = createMemo(() => new URLSearchParams(location.search));
  const requestedLanguage = createMemo(() => {
    const requested = single(query(), "languageCode");
    return preferences.languages()?.find(({ code }) => code === requested)?.code;
  });
  const language = createMemo(
    () =>
      requestedLanguage() ??
      preferences.languages()?.find(({ code }) => code === preferences.language())?.code,
  );
  createEffect(requestedLanguage, (code) => {
    if (code) preferences.changeLanguage(code);
  });
  const languageName = () =>
    preferences.languages()?.find(({ code }) => code === language())?.displayName;
  const filterKey = createMemo(() => vocabularyFilters(query()).toString());
  const filters = createMemo(() => new URLSearchParams(filterKey()));
  const page = createMemo(() => readPage(query()));
  const address = createMemo(() => {
    const code = language();
    return code ? vocabularyURL(code, filters(), page()) : "";
  });
  const [search, setSearch] = createSignal(() => vocabularyFilters(query()).get("q") ?? "");
  let searchTimer: number | undefined;
  const cancelSearch = () => window.clearTimeout(searchTimer);
  onCleanup(cancelSearch);

  const request = createMemo(() => {
    const code = language();
    if (code) return { code, page: page(), filters: filters() };
  });
  const words = createDeferred(
    () => {
      const input = request();
      if (input) {
        return listVocabulary(input.code, input.page, input.filters, requestSignal(15_000)).then(
          (data) => ({ input, data }),
        );
      }
    },
    { ssrSource: "client" },
  );
  const confirmedPage = () => {
    const result = words();
    return result?.input.code === language() ? result?.data : undefined;
  };
  const stats = createDeferred(
    () => {
      const code = language();
      if (code) return getVocabularyStats(code, requestSignal(15_000));
    },
    { ssrSource: "client" },
  );
  const visibleStats = () => {
    const result = stats();
    return result?.languageCode === language() ? result : undefined;
  };
  const loading = () => isPending(words);
  const [tableState, setTableState] = createStore<{
    address: string;
    selection: string[];
    error: string;
  }>(() => ({ address: address(), selection: [], error: "" }));
  const [editorState, setEditorState] = createStore<{
    language?: Language;
    detail?: { language: Language; id?: string };
    message: string;
  }>(() => ({ language: language(), detail: undefined, message: "" }), { message: "" });
  const [editorSaving, setEditorSaving] = createSignal(false);
  const [pendingBulk, setPendingBulk] = createOptimistic<VocabularyBulk>();
  const busy = () => editorSaving() || Boolean(pendingBulk());
  const currentBulk = () =>
    pendingBulk()?.languageCode === language() ? pendingBulk() : undefined;
  const activeDetail = () => {
    const detail = editorState.detail;
    return detail?.language === language() ? detail : undefined;
  };
  let panelGuard: PanelGuard | undefined;
  let addButton!: HTMLButtonElement;
  let panelOpener: HTMLElement | undefined;
  let tableViewport: HTMLDivElement | undefined;
  const [stepping, setStepping] = createSignal(false);
  const navigationPage = createMemo(() => {
    if (loading()) return;
    try {
      const result = words();
      if (result?.input === request()) return result?.data;
    } catch {
      // The table displays the request error. Word details can still be used.
    }
  });
  useBeforeLeave((event) => {
    if (event.defaultPrevented || !activeDetail()) return;
    if (typeof event.to === "string") {
      const destination = new URL(event.to, window.location.href);
      const nextLanguage = destination.searchParams.get("languageCode");
      if (destination.pathname === "/vocabulary" && (!nextLanguage || nextLanguage === language()))
        return;
    }
    if (panelGuard?.(() => event.retry(true))) event.preventDefault();
  });

  const visible = createMemo(() => {
    const page = confirmedPage();
    const removal = currentBulk();
    if (!page || removal?.action !== "delete") return page;
    const remaining = page.items.filter((entry) => !removal.ids.includes(entry.id));
    return {
      ...page,
      items: remaining,
      total: page.total - (page.items.length - remaining.length),
    };
  });
  const visibleStatus = (entry: VocabularyEntry) => {
    const change = currentBulk();
    return change?.status && change.ids.includes(entry.id) ? change.status : entry.status;
  };
  const detailResult = createDeferred(
    () => {
      const id = activeDetail()?.id;
      if (id) {
        return getVocabulary(id, requestSignal(15_000)).then(
          (entry) => ({ id, entry }),
          (cause: unknown) => ({
            id,
            entry:
              cause instanceof ApiError && cause.status === 404
                ? ("missing" as const)
                : ("failed" as const),
          }),
        );
      }
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  const detailEntry = () => {
    const result = detailResult();
    return result?.id === activeDetail()?.id ? result?.entry : undefined;
  };
  const selected = createMemo(() => {
    if (!tableState.selection.length) return [];
    const pageIds = new Set(confirmedPage()?.items.map((word) => word.id));
    return tableState.selection.filter((id) => pageIds.has(id));
  });
  const setSelection = (selection: string[]) => {
    setTableState((state) => {
      state.selection = selection;
    });
  };
  const setTableError = (error: string) => {
    setTableState((state) => {
      state.error = error;
    });
  };
  const maxPage = (result: VocabularyPage) =>
    Math.max(1, Math.ceil(result.total / result.pageSize));
  const reloadWords = () => refreshRequest(words);
  const reloadStats = () => refreshRequest(stats);
  const reload = () => {
    reloadWords();
    reloadStats();
  };
  const refreshDetail = () => refreshRequest(detailResult);
  let detailRefreshQueued = false;
  function editorBusy(busy: boolean) {
    setEditorSaving(busy);
    if (!busy && detailRefreshQueued) {
      detailRefreshQueued = false;
      refreshDetail();
    }
  }
  const broadcast = useVocabularyChanges((changedLanguage) => {
    if (changedLanguage === language()) {
      reload();
      if (editorSaving()) detailRefreshQueued = true;
      else refreshDetail();
    }
  });

  createEffect(() => location.search, cancelSearch);

  createEffect(
    () => [language(), address(), location.search] as const,
    ([code, canonical, current]) => {
      if (!code) return;
      if (current && canonical !== `/vocabulary${current}`)
        navigate(canonical, { replace: true, scroll: false });
    },
  );

  createEffect(
    () => {
      const result = words();
      if (result && result.input === request() && result.input.page > maxPage(result.data)) {
        return vocabularyURL(result.input.code, result.input.filters, maxPage(result.data));
      }
    },
    {
      effect: (url) => {
        if (url) navigate(url, { replace: true, scroll: false });
      },
      error: () => {}, // The table boundary displays the request error.
    },
  );

  function changeFilters(next: URLSearchParams, replace = false) {
    cancelSearch();
    const code = language();
    const canonical = vocabularyFilters(next);
    if (code && canonical.toString() !== filterKey()) {
      navigate(vocabularyURL(code, canonical), { replace, scroll: false });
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

  function open(id?: string) {
    const code = language();
    if (code)
      setEditorState((state) => {
        state.detail = { language: code, id };
      });
  }

  function requestOpen(id?: string) {
    const active = activeDetail();
    if (busy() || (active && active.id === id)) return;
    if (!active)
      panelOpener =
        document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const next = () => open(id);
    if (!panelGuard?.(next)) next();
  }

  function close() {
    setEditorState((state) => {
      state.detail = undefined;
    });
    queueMicrotask(() => {
      const target =
        panelOpener?.isConnected && panelOpener !== document.body ? panelOpener : addButton;
      target?.focus({ preventScroll: true });
    });
  }

  function adjacent(direction: -1 | 1): { id: string } | { page: number } | undefined {
    const result = navigationPage();
    if (!result || stepping()) return;
    const index = result.items.findIndex(({ id }) => id === activeDetail()?.id);
    if (index < 0) return;
    const id = result.items[index + direction]?.id;
    if (id) return { id };
    const nextPage = result.page + direction;
    if (nextPage >= 1 && nextPage <= maxPage(result)) return { page: nextPage };
  }

  async function step(direction: -1 | 1) {
    const next = adjacent(direction);
    const active = activeDetail();
    if (!next || !active || busy()) return;
    if ("id" in next) {
      requestOpen(next.id);
      return;
    }
    const from = address();
    const currentFilters = filters();
    setStepping(true);
    try {
      const result = await listVocabulary(
        active.language,
        next.page,
        currentFilters,
        AbortSignal.timeout(15_000),
      );
      if (from !== address() || active !== activeDetail()) return;
      const word = result.items.at(direction === 1 ? 0 : -1);
      if (!word) return;
      navigate(vocabularyURL(active.language, currentFilters, next.page), { scroll: false });
      open(word.id);
    } catch {
      if (from === address() && active === activeDetail())
        setTableError("Could not load the adjacent word. Try again.");
    } finally {
      setStepping(false);
    }
  }

  function changed(code: Language, text: string) {
    broadcast(code);
    if (code !== language()) return;
    setEditorState((state) => {
      state.message = text;
    });
    reload();
  }

  const saveBulk = action(function* (input: VocabularyBulk, from: string) {
    setPendingBulk(input);
    let affected: number;
    try {
      const result: Awaited<ReturnType<typeof bulkVocabulary>> = yield bulkVocabulary(input);
      affected = result.affected;
    } catch {
      if (from === address()) {
        setTableError("Could not confirm the changes. The table shows the last confirmed status.");
      }
      return;
    }

    const id = activeDetail()?.id;
    const detailAffected = id && input.ids.includes(id);
    if (detailAffected && input.action === "delete") close();
    yield Promise.allSettled([
      refresh(words),
      refresh(stats),
      ...(detailAffected && input.action === "setStatus" ? [refresh(detailResult)] : []),
    ]);
    broadcast(input.languageCode);
    if (input.languageCode !== language()) return;
    const label = `${affected} ${affected === 1 ? "word" : "words"}`;
    setEditorState((state) => {
      state.message = input.status
        ? `${label} marked ${statusLabel[input.status]}.`
        : `${label} deleted.`;
    });
    if (from === address()) setSelection([]);
  });

  function applyBulk(operation: VocabularyBulk["action"], status?: VocabularyBulk["status"]) {
    const code = language();
    if (!code || busy() || loading()) return;
    const ids = selected();
    if (!ids.length) return;
    const id = activeDetail()?.id;
    if (
      operation === "delete" &&
      id &&
      ids.includes(id) &&
      panelGuard?.(() => confirmBulk(code, operation, ids, status))
    )
      return;
    confirmBulk(code, operation, ids, status);
  }

  function confirmBulk(
    code: Language,
    operation: VocabularyBulk["action"],
    ids: string[],
    status?: VocabularyBulk["status"],
  ) {
    if (
      operation === "delete" &&
      !window.confirm(
        `Delete ${ids.length} selected ${ids.length === 1 ? "word" : "words"} and their article links?`,
      )
    )
      return;
    setTableError("");
    setEditorState((state) => {
      state.message = "";
    });
    void saveBulk({ action: operation, status, ids, languageCode: code }, tableState.address);
  }

  const failure = (message: string, retry: () => void) => (
    <div class={styles.controls}>
      <p role="alert" class={styles.error}>
        {message}
      </p>
      <button type="button" class="ui-button" onClick={retry}>
        Retry
      </button>
    </div>
  );
  const statusFilters = () => (
    <VocabularyStatusFilters
      status={filters().get("status")}
      change={(value) => changeFilter("status", value)}
    />
  );
  function goToPage(code: Language, target: number) {
    navigate(vocabularyURL(code, filters(), target), { scroll: false });
    if (tableViewport) tableViewport.scrollTop = 0;
  }

  return (
    <div class={styles.page}>
      <Title>Vocabulary · TaoTale</Title>
      <header class={styles.header}>
        <div>
          <Show when={languageName()}>
            <p class={["ui-label--section", styles.language]}>{languageName()}</p>
          </Show>
          <h1>Vocabulary</h1>
        </div>
        <div class={styles.controls}>
          <a href="/practice" class="ui-button">
            <Layers size={18} aria-hidden="true" />
            Practice
          </a>
          <button
            type="button"
            ref={addButton}
            class="ui-button ui-button--primary"
            disabled={!language() || busy()}
            onClick={() => requestOpen()}
          >
            <Plus size={18} aria-hidden="true" />
            Add word
          </button>
        </div>
      </header>
      <Show when={preferences.languageError()}>
        {failure("Could not load learning languages.", preferences.retryLanguages)}
      </Show>
      <Show when={preferences.languages()?.length === 0}>
        <p>No learning languages are enabled.</p>
      </Show>
      <Show
        when={language()}
        fallback={
          <Show when={!preferences.languageError() && !preferences.languages()}>
            <p role="status">Loading vocabulary…</p>
          </Show>
        }
      >
        {(code) => (
          <>
            <Errored
              fallback={() => (
                <>
                  {statusFilters()}
                  {failure("Could not load vocabulary statistics.", reloadStats)}
                </>
              )}
            >
              <Loading fallback={statusFilters()}>
                <VocabularyStatusFilters
                  status={filters().get("status")}
                  stats={visibleStats()}
                  change={(value) => changeFilter("status", value)}
                />
              </Loading>
            </Errored>
            <VocabularyFilters
              language={code()}
              filters={filters()}
              search={search()}
              topics={topics}
              change={changeFilter}
              searchInput={searchInput}
              clear={() => {
                setSearch("");
                changeFilters(new URLSearchParams());
              }}
            />
            <Show when={editorState.message}>
              <p role="status">{editorState.message}</p>
            </Show>
            <Show when={tableState.error}>
              <p role="alert" class={styles.error}>
                {tableState.error}
              </p>
            </Show>
            <div class={styles.workspace} data-detail={activeDetail() ? "true" : undefined}>
              <section class={styles.list} aria-label="Browse vocabulary">
                <Errored fallback={() => failure("Could not load vocabulary.", reloadWords)}>
                  <Loading
                    fallback={
                      <p role="status" class={styles.muted}>
                        Loading vocabulary…
                      </p>
                    }
                  >
                    <Show when={loading() && visible()}>
                      <p role="status" class={styles.muted}>
                        Refreshing vocabulary…
                      </p>
                    </Show>
                    <Show when={selected().length || currentBulk()}>
                      <div class={[styles.controls, styles.bulk]}>
                        <span role="status">
                          {currentBulk()
                            ? "Updating selected words…"
                            : `${selected().length} selected`}
                        </span>
                        <button
                          type="button"
                          class="ui-button"
                          disabled={loading() || busy()}
                          onClick={() => void applyBulk("setStatus", "LEARNING")}
                        >
                          Mark selected Learning
                        </button>
                        <button
                          type="button"
                          class="ui-button"
                          disabled={loading() || busy()}
                          onClick={() => void applyBulk("setStatus", "ACQUIRED")}
                        >
                          Mark selected Acquired
                        </button>
                        <button
                          type="button"
                          class="ui-button"
                          disabled={loading() || busy()}
                          onClick={() => void applyBulk("delete")}
                        >
                          Delete selected
                        </button>
                      </div>
                    </Show>
                    <Show
                      when={visible()}
                      fallback={
                        <p role="status" class={styles.muted}>
                          Loading vocabulary…
                        </p>
                      }
                    >
                      {(result) => (
                        <>
                          <header class={styles.panelHeader}>
                            <h2>Saved words</h2>
                            <span class={styles.muted}>
                              {result().total} {result().total === 1 ? "word" : "words"}
                            </span>
                          </header>
                          <div class={styles.tableViewport} ref={tableViewport} tabindex={0}>
                            <Show
                              when={result().items.length}
                              fallback={
                                <p class={[styles.emptyList, styles.muted]}>
                                  {filters().size
                                    ? "No words match your filters."
                                    : "No words saved in this language yet."}
                                </p>
                              }
                            >
                              <VocabularyTable
                                language={code()}
                                words={result().items}
                                wordStatus={visibleStatus}
                                topics={topics.items()}
                                selected={selected()}
                                activeId={activeDetail()?.id}
                                changeSelection={setSelection}
                                disabled={loading() || busy()}
                                open={requestOpen}
                              />
                            </Show>
                          </div>
                          <nav class={styles.panelFooter} aria-label="Vocabulary pages">
                            <span class={styles.muted}>
                              <Show when={result().items.length} fallback="Showing 0 words">
                                Showing {(result().page - 1) * result().pageSize + 1}–
                                {(result().page - 1) * result().pageSize + result().items.length} of{" "}
                                {result().total}
                              </Show>
                            </span>
                            <div class={styles.stepControls}>
                              <button
                                type="button"
                                class={[
                                  "ui-button ui-button--compact ui-button--icon",
                                  styles.iconButton,
                                ]}
                                aria-label="Previous page"
                                disabled={loading() || result().page <= 1}
                                onClick={() => goToPage(code(), result().page - 1)}
                              >
                                <ChevronLeft size={17} aria-hidden="true" />
                              </button>
                              <span class={styles.muted}>
                                Page {result().page} of {maxPage(result())}
                              </span>
                              <button
                                type="button"
                                class={[
                                  "ui-button ui-button--compact ui-button--icon",
                                  styles.iconButton,
                                ]}
                                aria-label="Next page"
                                disabled={loading() || result().page >= maxPage(result())}
                                onClick={() => goToPage(code(), result().page + 1)}
                              >
                                <ChevronRight size={17} aria-hidden="true" />
                              </button>
                            </div>
                          </nav>
                        </>
                      )}
                    </Show>
                  </Loading>
                </Errored>
              </section>
              <Show when={activeDetail()} keyed>
                {(active) => (
                  <VocabularyWordEditor
                    language={active.language}
                    id={active.id}
                    loaded={detailEntry()}
                    loading={isPending(detailResult)}
                    wordStatus={visibleStatus}
                    reload={refreshDetail}
                    topics={topics}
                    disabled={Boolean(pendingBulk())}
                    close={close}
                    open={open}
                    previous={Boolean(adjacent(-1))}
                    next={Boolean(adjacent(1))}
                    step={(direction) => void step(direction)}
                    registerGuard={(guard) => {
                      panelGuard = guard;
                    }}
                    busyChanged={editorBusy}
                    changed={(message) => changed(active.language, message)}
                  />
                )}
              </Show>
            </div>
          </>
        )}
      </Show>
    </div>
  );
}
