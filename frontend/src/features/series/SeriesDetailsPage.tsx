import { Title } from "@solidjs/meta";
import { useNavigate } from "@solidjs/router";
import { ArrowLeft, Plus, Settings2 } from "@lucide/solid";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import {
  ApiError,
  getSeries,
  deleteSeries,
  deleteItem,
  setSeriesFavorite,
  type SeriesDetails,
  type Chapter,
} from "../../api/client";
import Page from "../../components/Page";
import { usePreferences } from "../../preferences/Preferences";
import { CardCover, CardFavorite } from "../library/CardParts";
import { ReadingStatusLabel } from "../library/ReadingStatusControl";
import { useFavorite } from "../library/useFavorite";
import { useLibraryReturn } from "../library/return";
import { progressLabel } from "../library/progress";
import { formatTime } from "../reader/playback";
import TopicChip from "../topics/TopicChip";
import SeriesShortcut, { difficulty } from "./SeriesShortcut";
import SeriesMetadataDialog from "./SeriesMetadataDialog";
import AddItemsDialog from "./AddItemsDialog";
import ChapterRow from "./ChapterRow";
import { useReorder } from "./useReorder";
import styles from "./Series.module.css";

export default function SeriesDetailsPage(props: { id: string }) {
  const back = useLibraryReturn();
  const [data, setData] = createSignal<SeriesDetails | null>();
  const [loading, setLoading] = createSignal(true);
  const [failed, setFailed] = createSignal(false);
  let disposed = false;
  let request: AbortController | undefined;
  let completion: PromiseWithResolvers<boolean> | undefined;
  function refresh() {
    if (disposed) return Promise.resolve(false);
    // Overlapping writes all need the result of the newest read. Aborting
    // an older read must not release a pending reorder or report a failure.
    const result = (completion ??= Promise.withResolvers<boolean>());
    request?.abort();
    request = new AbortController();
    setLoading(true);
    void load(request.signal, result);
    return result.promise;
  }
  async function load(signal: AbortSignal, result: PromiseWithResolvers<boolean>) {
    let next: SeriesDetails | null | undefined;
    try {
      next = await getSeries(props.id, AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) next = null;
    }
    if (signal.aborted) return;
    if (next !== undefined) setData(next);
    setFailed(!next);
    setLoading(false);
    completion = undefined;
    result.resolve(!!next);
  }
  createEffect(
    () => props.id,
    () => {
      void refresh();
    },
  );
  onCleanup(() => {
    disposed = true;
    request?.abort();
    completion?.resolve(false);
  });
  return (
    <Show
      when={data() !== null}
      fallback={
        <Page title="Series not found">
          <a href={back("/library")}>Back to Library</a>
        </Page>
      }
    >
      <Show when={failed()}>
        <div role="alert" class={styles.error}>
          Could not load the latest Series details.{" "}
          <button
            type="button"
            class="ui-button"
            disabled={loading()}
            onClick={() => void refresh()}
          >
            Retry
          </button>{" "}
          <Show when={!data()}>
            <a href={back("/library")}>Back to Library</a>
          </Show>
        </div>
      </Show>
      <Show
        when={data()}
        fallback={
          <Show when={loading()}>
            <div class={styles.skeleton} role="status">
              Loading Series…
            </div>
          </Show>
        }
      >
        {(details) => (
          <SeriesView data={details()} refresh={refresh} loading={loading()} stale={failed()} />
        )}
      </Show>
    </Show>
  );
}

function SeriesView(props: {
  data: SeriesDetails;
  refresh: () => Promise<boolean>;
  loading: boolean;
  stale: boolean;
}) {
  const navigate = useNavigate();
  const preferences = usePreferences();
  const back = useLibraryReturn();
  const series = () => props.data.series;
  const library = () => back("/library?languageCode=" + series().languageCode);
  const state = () => JSON.stringify({ library: library() });
  const [managing, setManaging] = createSignal(false);
  const [dialog, setDialog] = createSignal<"edit" | "append">();
  let editButton!: HTMLButtonElement;
  const [deleting, setDeleting] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const [error, setError] = createSignal("");
  const favorite = useFavorite(series, () => props.refresh(), setSeriesFavorite);
  const reorder = useReorder({
    series,
    chapters: () => props.data.chapters,
    blocked: () => props.loading || props.stale || deleting(),
    refresh: () => props.refresh(),
  });
  const busy = () => props.loading || props.stale || deleting() || !!reorder.pending();
  const blocked = () => busy() || !!reorder.picked();
  const chapterURL = () => "/create?seriesId=" + series().id;
  const language = () =>
    preferences.languages()?.find((l) => l.code === series().languageCode)?.displayName ??
    series().languageCode;

  async function metadataSaved() {
    await props.refresh();
    requestAnimationFrame(() => editButton?.focus());
  }

  async function remove(chapter?: Chapter) {
    const parent = series();
    const count = parent.itemCount;
    const question = chapter
      ? `Delete “${chapter.title?.trim() || "Untitled draft"}” (chapter ${chapter.position} of “${parent.title}”) and its recording? Linked vocabulary entries will remain.`
      : `Delete Series “${parent.title}” (${count} ${count === 1 ? "chapter" : "chapters"})? This removes the Series metadata, Topic links and order. Chapters become standalone items and keep their text, audio, cover, metadata, vocabulary, reading status and resume position.`;
    if (blocked() || !window.confirm(question)) return;
    setDeleting(true);
    setError("");
    let message = "";
    try {
      if (chapter) {
        await deleteItem(chapter.itemId, {
          id: parent.id,
          title: parent.title,
          version: parent.version,
          position: chapter.position,
        });
      } else {
        await deleteSeries(parent);
      }
    } catch (cause) {
      message =
        cause instanceof ApiError && cause.status === 409
          ? "The Series changed. Review the latest chapters before deleting."
          : "Could not confirm deletion. Check the latest details before retrying.";
    }
    if (disposed) return;
    if (chapter || message) await props.refresh();
    if (disposed) return;
    setDeleting(false);
    if (!chapter && !message) return navigate(library(), { replace: true });
    setError(message);
    requestAnimationFrame(() => {
      if (!disposed) document.getElementById("manage-series")?.focus();
    });
  }

  return (
    <section class={styles.page} aria-labelledby="series-title">
      <Title>{series().title} · TaoTale</Title>
      <div class={styles.bar}>
        <a class="ui-button ui-button--quiet ui-button--compact" href={library()}>
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Library
        </a>
        <button
          id="manage-series"
          type="button"
          class="ui-button"
          disabled={busy() && !props.stale}
          aria-pressed={managing() ? "true" : "false"}
          onClick={() => {
            if (reorder.picked()) reorder.cancel();
            setManaging(!managing());
            setError("");
          }}
        >
          <Settings2 size={16} aria-hidden="true" />
          {managing() ? "Done managing" : "Manage Series"}
        </button>
      </div>
      <header class={styles.overview}>
        <div class={styles.book}>
          <CardCover image={series().coverImageId} series />
        </div>
        <div class={styles.stack}>
          <div class={styles.bar}>
            <div class={styles.info}>
              <span class="ui-badge">Series</span>
              {language()} · {difficulty(series().difficultyRange)}
            </div>
            <CardFavorite inline control={favorite} />
          </div>
          <h1 id="series-title" lang={series().languageCode}>
            {series().title}
          </h1>
          <Show when={series().description}>
            <p class={styles.description}>{series().description}</p>
          </Show>
          <Show when={series().topics.length}>
            <div class={styles.actions}>
              <For each={series().topics}>
                {(t) => <TopicChip name={t.name} colors={t.colors} />}
              </For>
            </div>
          </Show>
          <div class={styles.info}>
            <Show
              when={series().readingStatus}
              fallback={<strong>{series().itemCount ? "Draft only" : "Empty"}</strong>}
            >
              <ReadingStatusLabel status={series().readingStatus} />
            </Show>
            <span>
              {series().itemCount} {series().itemCount === 1 ? "chapter" : "chapters"}
            </span>
            <Show when={series().draftItemCount}>
              <span>
                {series().draftItemCount} {series().draftItemCount === 1 ? "draft" : "drafts"}
              </span>
            </Show>
            <Show when={series().publishedItemCount}>
              <span>
                {series().totalDurationMs
                  ? formatTime(series().totalDurationMs) +
                    (series().durationIncomplete ? " (partial duration)" : "")
                  : "Audio unavailable"}
              </span>
            </Show>
          </div>
          <Show
            when={series().publishedItemCount}
            fallback={
              <p>
                {series().itemCount
                  ? "Open a draft to prepare it for publication."
                  : "Create a chapter or add existing items to start your Series."}
              </p>
            }
          >
            <div class={styles.progress}>
              <div class={styles.stack}>
                <span>{progressLabel(series())}</span>
                <progress
                  aria-label="Chapters completed"
                  value={series().completedItemCount}
                  max={series().publishedItemCount}
                />
              </div>
              <SeriesShortcut
                series={series()}
                primary
                returnTo={library()}
                refresh={props.refresh}
                disabled={blocked()}
              />
            </div>
          </Show>
          <Show when={favorite.failed()}>
            <p role="alert" class={styles.error}>
              Could not update favorite. Try again.
            </p>
          </Show>
        </div>
      </header>
      <Show when={managing() || !series().publishedItemCount}>
        <div class={styles.actions}>
          <Show when={managing()}>
            <button
              ref={editButton}
              type="button"
              disabled={blocked()}
              class="ui-button"
              onClick={() => setDialog("edit")}
            >
              Edit details
            </button>
            <button
              type="button"
              disabled={blocked()}
              class="ui-button ui-button--primary"
              popovertarget="add-chapters"
            >
              <Plus size={16} aria-hidden="true" />
              Add chapters
            </button>
          </Show>
          <div
            class={managing() ? "ui-dropdown ui-dropdown--menu" : styles.actions}
            id="add-chapters"
            popover={managing() ? "auto" : undefined}
          >
            <a href={blocked() ? undefined : chapterURL()} state={state()} class="ui-button">
              Create new chapter
            </a>
            <button
              type="button"
              disabled={blocked()}
              class="ui-button"
              onClick={(e) => {
                if (managing()) e.currentTarget.parentElement?.hidePopover();
                setDialog("append");
              }}
            >
              Add existing items
            </button>
          </div>
          <Show when={managing()}>
            <button
              type="button"
              disabled={blocked()}
              class="ui-button ui-button--text ui-button--danger"
              onClick={() => void remove()}
            >
              Delete Series
            </button>
          </Show>
        </div>
      </Show>
      <Show when={error()}>
        <p role="alert" class={styles.error}>
          {error()}
        </p>
      </Show>
      <Show when={series().itemCount}>
        <h2>Chapters</h2>
        <Show when={managing()}>
          <div class={styles.hint}>
            <p id="reorder-help">
              Drag a handle or pick one up and select another position. With a keyboard, press
              Space, use the arrow keys, then press Space to place or Escape to cancel.
            </p>
            <p role="status" class={styles.notice}>
              {reorder.notice()}
            </p>
          </div>
        </Show>
        <ol class={styles.list} aria-busy={busy() ? "true" : "false"}>
          <For each={reorder.pending() ?? props.data.chapters} keyed={(chapter) => chapter.itemId}>
            {(chapter, index) => (
              <ChapterRow
                chapter={chapter()}
                index={index()}
                series={series()}
                state={state()}
                managing={managing()}
                blocked={blocked()}
                busy={busy()}
                reorder={reorder}
                remove={remove}
                refresh={props.refresh}
              />
            )}
          </For>
        </ol>
      </Show>
      <Show when={dialog() === "edit"}>
        <SeriesMetadataDialog
          mode="edit"
          series={series()}
          close={() => setDialog(undefined)}
          saved={metadataSaved}
          refresh={props.refresh}
        />
      </Show>
      <Show when={dialog() === "append"}>
        <AddItemsDialog
          series={series()}
          refresh={props.refresh}
          blocked={busy()}
          close={() => setDialog(undefined)}
        />
      </Show>
    </section>
  );
}
