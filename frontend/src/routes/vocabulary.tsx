import { Title } from "@solidjs/meta";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  Errored,
  Loading,
  Show,
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  isPending,
  onCleanup,
} from "solid-js";
import {
  ApiError,
  bulkVocabulary,
  getVocabulary,
  getVocabularyStats,
  listVocabulary,
  type VocabularyBulk,
  type VocabularyPage,
} from "../api/client";
import { refreshRequest, requestSignal } from "../api/reactive";
import controls from "../components/Controls.module.css";
import { readPage, searchLimit, single } from "../features/listQuery";
import { useTopics } from "../features/topics/TopicsProvider";
import { vocabularyFilters, vocabularyURL } from "../features/vocabulary/query";
import VocabularyFilters from "../features/vocabulary/VocabularyFilters";
import VocabularyTable from "../features/vocabulary/VocabularyTable";
import VocabularyWordEditor from "../features/vocabulary/VocabularyWordEditor";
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
  const visible = () => {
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
  const [selection, setSelection] = createSignal<string[]>([]);
  const [detail, setDetail] = createSignal<{ language: Language; id?: string }>();
  const [mutation, setMutation] = createSignal<"editor" | "bulk">();
  const [message, setMessage] = createSignal("");
  const [error, setError] = createSignal("");
  const activeDetail = createMemo(() => (detail()?.language === language() ? detail() : undefined));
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
  const selected = createMemo(() =>
    selection().filter((id) => visible()?.items.some((word) => word.id === id)),
  );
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
    setMutation(busy ? "editor" : undefined);
    if (!busy && detailRefreshQueued) {
      detailRefreshQueued = false;
      refreshDetail();
    }
  }
  const broadcast = useVocabularyChanges((changedLanguage) => {
    if (changedLanguage === language()) {
      reload();
      if (mutation() === "editor") detailRefreshQueued = true;
      else refreshDetail();
    }
  });

  createEffect(() => location.search, cancelSearch);

  createEffect(address, () => {
    setSelection([]);
    setError("");
  });

  createEffect(language, () => {
    setMessage("");
    setDetail(undefined);
  });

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
    if (code) setDetail({ language: code, id });
  }

  function changed(code: Language, text: string) {
    broadcast(code);
    if (code !== language()) return;
    setMessage(text);
    reload();
  }

  async function applyBulk(action: VocabularyBulk["action"], status?: VocabularyBulk["status"]) {
    const code = language();
    if (!code || mutation() || loading()) return;
    const ids = selected();
    if (!ids.length) return;
    if (
      action === "delete" &&
      !window.confirm(
        `Delete ${ids.length} selected ${ids.length === 1 ? "word" : "words"} and their article links?`,
      )
    )
      return;
    setMutation("bulk");
    setMessage("");
    setError("");
    try {
      const { affected } = await bulkVocabulary({ action, status, ids, languageCode: code });
      const label = `${affected} ${affected === 1 ? "word" : "words"}`;
      changed(code, status ? `${label} marked ${statusLabel[status]}.` : `${label} deleted.`);
      if (code !== language()) return;
      setSelection([]);
      const id = activeDetail()?.id;
      if (id && ids.includes(id)) {
        if (action === "delete") setDetail(undefined);
        else refreshDetail();
      }
    } catch {
      if (code === language())
        setError("Could not confirm the changes. The table shows the last confirmed status.");
    } finally {
      setMutation(undefined);
    }
  }

  const failure = (message: string, retry: () => void) => (
    <div class={styles.controls}>
      <p role="alert" class={styles.error}>
        {message}
      </p>
      <button type="button" class={controls.secondary} onClick={retry}>
        Retry
      </button>
    </div>
  );
  return (
    <div class={styles.page}>
      <Title>Vocabulary · TaoTale</Title>
      <header class={styles.header}>
        <div>
          <h1>Vocabulary</h1>
          <Show when={languageName()}>
            <p>{languageName()}</p>
          </Show>
        </div>
        <button
          type="button"
          class={controls.primary}
          disabled={!language() || Boolean(mutation())}
          onClick={() => open()}
        >
          Add word
        </button>
      </header>
      <Errored fallback={() => failure("Could not load vocabulary statistics.", reloadStats)}>
        <Loading fallback={null}>
          <Show when={visibleStats()}>
            {(totals) => (
              <dl class={styles.summary} aria-label="Vocabulary statistics">
                <div>
                  <dt>Total words</dt>
                  <dd>{totals().total}</dd>
                </div>
                <div>
                  <dt>Learning</dt>
                  <dd>{totals().learning}</dd>
                </div>
                <div>
                  <dt>Acquired</dt>
                  <dd>{totals().acquired}</dd>
                </div>
                <div>
                  <dt>Referenced texts</dt>
                  <dd>{totals().referencedTexts}</dd>
                </div>
              </dl>
            )}
          </Show>
        </Loading>
      </Errored>
      <Show when={preferences.languageError()}>
        {failure("Could not load learning languages.", preferences.retryLanguages)}
      </Show>
      <Show when={preferences.languages()?.length === 0}>
        <p>No learning languages are enabled.</p>
      </Show>
      <Show when={activeDetail()} keyed>
        {(active) => (
          <VocabularyWordEditor
            language={active.language}
            id={active.id}
            loaded={detailEntry()}
            loading={isPending(detailResult)}
            reload={refreshDetail}
            topics={topics}
            disabled={mutation() === "bulk"}
            close={() => setDetail(undefined)}
            open={open}
            busyChanged={editorBusy}
            changed={(message) => changed(active.language, message)}
          />
        )}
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
          <section class={styles.list} aria-label="Browse vocabulary">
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
            <Show when={message()}>
              <p role="status">{message()}</p>
            </Show>
            <Show when={error()}>
              <p role="alert" class={styles.error}>
                {error()}
              </p>
            </Show>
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
                <Show when={selected().length}>
                  <div class={styles.controls}>
                    <span role="status">
                      {mutation() === "bulk"
                        ? "Updating selected words…"
                        : `${selected().length} selected`}
                    </span>
                    <button
                      type="button"
                      class={controls.secondary}
                      disabled={loading() || Boolean(mutation())}
                      onClick={() => void applyBulk("setStatus", "LEARNING")}
                    >
                      Mark selected Learning
                    </button>
                    <button
                      type="button"
                      class={controls.secondary}
                      disabled={loading() || Boolean(mutation())}
                      onClick={() => void applyBulk("setStatus", "ACQUIRED")}
                    >
                      Mark selected Acquired
                    </button>
                    <button
                      type="button"
                      class={controls.secondary}
                      disabled={loading() || Boolean(mutation())}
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
                      <Show
                        when={result().items.length}
                        fallback={
                          <p class={styles.muted}>
                            {filters().size
                              ? "No words match your filters."
                              : "No words saved in this language yet."}
                          </p>
                        }
                      >
                        <VocabularyTable
                          language={code()}
                          words={result().items}
                          topics={topics.items()}
                          selected={selected()}
                          changeSelection={setSelection}
                          disabled={loading() || Boolean(mutation())}
                          open={open}
                        />
                      </Show>
                      <Show when={maxPage(result()) > 1}>
                        <nav class={styles.paging} aria-label="Vocabulary pages">
                          <Show when={result().page > 1}>
                            <a
                              class={controls.secondary}
                              href={vocabularyURL(code(), filters(), result().page - 1)}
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
                              href={vocabularyURL(code(), filters(), result().page + 1)}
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
          </section>
        )}
      </Show>
    </div>
  );
}
