import { BookOpen } from "@lucide/solid";
import { useNavigate } from "@solidjs/router";
import { createSignal, onCleanup, Show } from "solid-js";
import { ApiError, getSeries, setSeriesFavorite, type SeriesSummary } from "../../api/client";
import { formatTime } from "../reader/playback";
import { CardCover, CardFavorite, CardTopics, difficultyLabels } from "./CardParts";
import styles from "./Library.module.css";
import { ReadingStatusLabel } from "./ReadingStatusControl";
import { progressLabel } from "./progress";
import { useFavorite } from "./useFavorite";

const actions = { new: "Start reading", in_progress: "Continue reading", completed: "Read again" };

function difficulty(range: SeriesSummary["difficultyRange"]) {
  if (!range) return "Unspecified";
  const low = difficultyLabels[range.min];
  return range.min === range.max ? low : `${low}–${difficultyLabels[range.max]}`;
}

export default function LibrarySeriesCard(props: {
  series: SeriesSummary;
  returnTo: string;
  refresh: () => Promise<unknown>;
}) {
  const navigate = useNavigate();
  const favorite = useFavorite(
    () => props.series,
    () => props.refresh(),
    setSeriesFavorite,
  );
  const href = () => `/series/${props.series.id}`;
  const returnState = () => ({ library: props.returnTo });
  const [opening, setOpening] = createSignal(false);
  const [message, setMessage] = createSignal("");
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());

  async function openReader() {
    const { id, suggestedItemId } = props.series;
    if (!suggestedItemId || opening()) return;
    setOpening(true);
    setMessage("");
    try {
      // Recheck only this shortcut on activation. A moved or deleted chapter
      // may still have a perfectly valid standalone Reader URL.
      const latest = await getSeries(
        id,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
      );
      if (lifetime.signal.aborted) return;
      if (latest.series.suggestedItemId !== suggestedItemId) {
        setMessage("The suggested chapter changed. Review the updated Series.");
        await props.refresh();
        return;
      }
      navigate(`/items/${suggestedItemId}`, { state: returnState() });
    } catch (error) {
      if (lifetime.signal.aborted) return;
      setMessage("Could not open this chapter. Open Series or try again.");
      if (error instanceof ApiError && error.status === 404) await props.refresh();
    } finally {
      if (!lifetime.signal.aborted) setOpening(false);
    }
  }

  return (
    <article class={styles.card}>
      <CardCover image={props.series.coverImageId} series />
      <div class={styles.cardMeta}>
        <div class={styles.metadata}>
          <span class={["ui-badge", styles.publishedBadge]}>Series</span>
          <span>{difficulty(props.series.difficultyRange)}</span>
          <Show
            when={props.series.readingStatus}
            fallback={
              <strong class={styles.availability}>
                {props.series.itemCount ? "Draft only" : "Empty"}
              </strong>
            }
          >
            {(status) => <ReadingStatusLabel status={status()} />}
          </Show>
        </div>
        <CardTopics topics={props.series.topics} />
      </div>
      <div class={styles.articleText}>
        <h2 class={styles.cardTitle} lang={props.series.languageCode}>
          <a class={styles.titleLink} href={href()} state={JSON.stringify(returnState())}>
            {props.series.title}
          </a>
        </h2>
        <Show when={props.series.description}>
          <p class={styles.excerpt}>{props.series.description}</p>
        </Show>
        <div class={styles.statistics}>
          <span>
            {props.series.itemCount} {props.series.itemCount === 1 ? "chapter" : "chapters"}
          </span>
          <Show when={props.series.draftItemCount}>
            <span>
              {" "}
              · {props.series.draftItemCount}{" "}
              {props.series.draftItemCount === 1 ? "draft" : "drafts"}
            </span>
          </Show>
          <Show
            when={props.series.publishedItemCount}
            fallback={
              <div>
                {props.series.itemCount
                  ? "Open a draft to prepare it for publication."
                  : "Add a chapter to start reading."}
              </div>
            }
          >
            <div>{progressLabel(props.series)}</div>
          </Show>
        </div>
      </div>
      <div class={styles.cardFooter}>
        <div class={styles.date}>
          <Show when={props.series.publishedItemCount}>
            {props.series.totalDurationMs
              ? formatTime(props.series.totalDurationMs)
              : "Audio unavailable"}
            <Show when={props.series.durationIncomplete && props.series.totalDurationMs > 0}>
              <span>Partial duration</span>
            </Show>
          </Show>
        </div>
        <div class={[styles.cardActions, styles.seriesActions]}>
          <CardFavorite control={favorite} />
          <a
            class="ui-button ui-button--quiet ui-button--compact"
            href={href()}
            state={JSON.stringify(returnState())}
          >
            Open Series
          </a>
          <Show when={props.series.readingStatus}>
            {(status) => (
              <button
                type="button"
                class={["ui-button ui-button--text ui-button--compact", styles.read]}
                disabled={opening()}
                onClick={() => void openReader()}
              >
                <BookOpen size={16} aria-hidden="true" />
                {opening() ? "Opening…" : actions[status()]}
              </button>
            )}
          </Show>
        </div>
      </div>
      <Show when={favorite.failed() || message()}>
        <div class={styles.feedback}>
          <p role="alert">{message() || "Could not update favorite. Try again."}</p>
        </div>
      </Show>
    </article>
  );
}
