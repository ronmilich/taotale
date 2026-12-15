import SeriesShortcut, { difficulty } from "../series/SeriesShortcut";
import { Show } from "solid-js";
import { setSeriesFavorite, type SeriesSummary } from "../../api/client";
import { formatTime } from "../reader/playback";
import { CardCover, CardFavorite, CardTopics } from "./CardParts";
import styles from "./Library.module.css";
import { ReadingStatusLabel } from "./ReadingStatusControl";
import { progressLabel } from "./progress";
import { useFavorite } from "./useFavorite";

export default function LibrarySeriesCard(props: {
  series: SeriesSummary;
  returnTo: string;
  refresh: () => Promise<unknown>;
}) {
  const favorite = useFavorite(
    () => props.series,
    () => props.refresh(),
    setSeriesFavorite,
  );
  const href = () => `/series/${props.series.id}`;
  const returnState = () => ({ library: props.returnTo });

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
          <SeriesShortcut series={props.series} refresh={props.refresh} returnTo={props.returnTo} />
        </div>
      </div>
      <Show when={favorite.failed()}>
        <div class={styles.feedback}>
          <p role="alert">Could not update favorite. Try again.</p>
        </div>
      </Show>
    </article>
  );
}
