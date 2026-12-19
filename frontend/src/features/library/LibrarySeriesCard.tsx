import { LibraryBig } from "@lucide/solid";
import { Show } from "solid-js";
import { setSeriesFavorite, type SeriesSummary } from "../../api/client";
import SeriesShortcut from "../series/SeriesShortcut";
import { CardCover, CardFavorite, CardText, CardTopics } from "./CardParts";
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
  const seriesLabel = () => {
    const count = props.series.itemCount;
    const progress = progressLabel(props.series);
    return `Open Series · ${count} ${count === 1 ? "chapter" : "chapters"}${progress ? " · " + progress : ""}`;
  };

  return (
    <article class={styles.card}>
      <CardCover image={props.series.coverImageId} series />
      <CardText
        title={props.series.title}
        language={props.series.languageCode}
        description={props.series.description}
        href={href()}
        returnTo={props.returnTo}
      />
      <div class={styles.cardFooter}>
        <div class={styles.cardMeta}>
          <ReadingStatusLabel
            status={props.series.readingStatus}
            iconOnly
            availability={props.series.itemCount ? "Draft only" : "Empty"}
          />
          <CardTopics topics={props.series.topics} />
        </div>
        <div class={styles.cardActions}>
          <CardFavorite control={favorite} />
          <a
            class="ui-button ui-button--quiet ui-button--compact"
            href={href()}
            state={JSON.stringify({ library: props.returnTo })}
            title={seriesLabel()}
            aria-label="Open Series"
          >
            <LibraryBig size={17} aria-hidden="true" />
            {props.series.itemCount}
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
