import { BookOpen, LibraryBig, Star } from "@lucide/solid";
import { For, Show, type ParentProps } from "solid-js";
import { coverURL, type Topic, type LearningLanguage } from "../../api/client";
import TopicChip from "../topics/TopicChip";
import styles from "./Library.module.css";
import type { useFavorite } from "./useFavorite";

export const difficultyLabels = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

export function CardCover(props: { image: string | null; series?: boolean }) {
  return (
    <div class={[styles.cover, { [styles.seriesCover]: props.series }]} aria-hidden="true">
      <Show when={props.series} fallback={<BookOpen size={34} />}>
        <LibraryBig size={38} />
      </Show>
      <Show when={props.image} keyed>
        {(id) => (
          <img
            src={coverURL(id)}
            alt=""
            loading="lazy"
            decoding="async"
            onError={(event) => (event.currentTarget.hidden = true)}
          />
        )}
      </Show>
    </div>
  );
}

export function CardText(
  props: ParentProps<{
    title: string;
    language?: LearningLanguage["code"];
    description: string | null;
    href: string;
    returnTo: string;
  }>,
) {
  return (
    <div class={styles.articleText}>
      {props.children}
      <h2 class={styles.cardTitle} lang={props.language}>
        <a
          class={styles.titleLink}
          href={props.href}
          state={JSON.stringify({ library: props.returnTo })}
          title={props.title}
        >
          {props.title}
        </a>
      </h2>
      <Show when={props.description?.trim()}>
        <p class={styles.excerpt} title={props.description ?? undefined}>
          {props.description}
        </p>
      </Show>
    </div>
  );
}

export function CardTopics(props: { topics: Topic[] }) {
  return (
    <div class={styles.tags}>
      <For each={props.topics.slice(0, 2)}>
        {(topic) => <TopicChip name={topic.name} colors={topic.colors} />}
      </For>
      <Show when={props.topics.length > 2}>
        <span aria-label={`${props.topics.length - 2} more topics`}>
          +{props.topics.length - 2}
        </span>
      </Show>
    </div>
  );
}

export function CardFavorite(props: { control: ReturnType<typeof useFavorite>; inline?: boolean }) {
  const label = () => (props.control.favorite() ? "Remove from Favorites" : "Favorite");
  return (
    <button
      type="button"
      class={[
        "ui-button ui-button--quiet ui-button--compact ui-button--icon ui-button--toggle",
        { [styles.star]: !props.inline },
      ]}
      aria-label={label()}
      title={label()}
      aria-pressed={props.control.favorite() ? "true" : "false"}
      aria-busy={props.control.pending() ? "true" : undefined}
      disabled={props.control.pending()}
      onClick={() => void props.control.toggle()}
    >
      <Star
        size={17}
        fill={props.control.favorite() ? "currentColor" : "none"}
        aria-hidden="true"
      />
    </button>
  );
}
