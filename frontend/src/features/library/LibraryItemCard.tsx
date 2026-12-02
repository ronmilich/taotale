import { BookOpen, Download, Ellipsis, Pencil, Star, Trash2 } from "@lucide/solid";
import { For, Show, createMemo, createSignal, createUniqueId } from "solid-js";
import { ApiError, coverURL, downloadItemAudio, type Item, type Topic } from "../../api/client";
import TopicChip from "../topics/TopicChip";
import styles from "./Library.module.css";
import { useFavorite } from "./useFavorite";

const difficultyLabels = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export default function LibraryItemCard(props: {
  item: Item;
  topics?: Topic[];
  refresh: () => Promise<unknown>;
  remove: (id: string) => void;
  deleteFailed: boolean;
}) {
  const draft = () => props.item.status === "draft";
  const title = () => props.item.title?.trim() || (draft() ? "Untitled draft" : "Untitled article");
  const href = () => (draft() ? `/create?draftId=${props.item.id}` : `/items/${props.item.id}`);
  const difficulty = () =>
    props.item.difficulty ? difficultyLabels[props.item.difficulty] : "Unspecified";
  const date = createMemo(() =>
    draft() ? props.item.updatedAt : (props.item.publishedAt ?? props.item.createdAt),
  );
  const tags = createMemo(
    () => props.topics?.filter((topic) => props.item.topicIds.includes(topic.id)) ?? [],
  );
  const { favorite, pending, failed, toggle } = useFavorite(
    () => props.item,
    () => props.refresh(),
  );
  const [downloading, setDownloading] = createSignal(false);
  const [downloadError, setDownloadError] = createSignal("");
  const menuId = createUniqueId();
  let menu!: HTMLElement;
  const recording = () =>
    !draft() && props.item.audioStatus === "READY" ? props.item.audioAssetId : null;

  function remove() {
    menu.hidePopover();
    if (
      pending() ||
      !window.confirm(
        `Delete “${title()}”? The article and any recording will be removed. Linked vocabulary entries will remain.`,
      )
    )
      return;
    props.remove(props.item.id);
  }

  async function download() {
    const asset = recording();
    if (!asset || downloading()) return;
    menu.hidePopover();
    const id = props.item.id;
    setDownloadError("");
    setDownloading(true);
    try {
      const audio = await downloadItemAudio(id, asset);
      const url = URL.createObjectURL(audio);
      const link = document.createElement("a");
      link.href = url;
      link.download = `taotale-${id}.mp3`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (cause) {
      const unavailable =
        cause instanceof ApiError &&
        ["AUDIO_UNAVAILABLE", "AUDIO_NOT_FOUND", "ITEM_NOT_FOUND"].includes(cause.code);
      setDownloadError(
        unavailable ? "Audio unavailable." : "Could not download the audio. Try again.",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <article class={styles.card}>
      <div class={styles.cover} aria-hidden="true">
        <BookOpen size={34} />
        <Show when={props.item.coverImageId} keyed>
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
      <div class={styles.cardMeta}>
        <div class={styles.metadata}>
          <span class={["ui-badge", draft() ? styles.draftBadge : styles.publishedBadge]}>
            {draft() ? "Draft" : "Published"}
          </span>
          <span>{difficulty()}</span>
        </div>
        <div class={styles.tags} data-empty={!tags().length}>
          <For each={tags().slice(0, 2)}>
            {(topic) => <TopicChip name={topic.name} colors={topic.colors} />}
          </For>
          <Show when={tags().length > 2}>
            <span aria-label={`${tags().length - 2} more topics`}>+{tags().length - 2}</span>
          </Show>
        </div>
      </div>
      <div class={styles.articleText}>
        <h2
          class={styles.cardTitle}
          lang={props.item.title?.trim() ? props.item.languageCode : undefined}
        >
          <a class={styles.titleLink} href={href()}>
            {title()}
          </a>
        </h2>
        <Show when={props.item.description?.trim()}>
          <p class={styles.excerpt}>{props.item.description}</p>
        </Show>
      </div>
      <div class={styles.cardFooter}>
        <div class={styles.date}>
          <time datetime={date()} title={draft() ? "Last updated" : "Published"}>
            {dateFormat.format(new Date(date()))}
          </time>
          <Show when={!draft() && !recording()}>
            <span>Audio unavailable</span>
          </Show>
        </div>
        <div class={styles.cardActions}>
          <button
            type="button"
            class={[
              "ui-button ui-button--quiet ui-button--compact ui-button--icon ui-button--toggle",
              styles.star,
            ]}
            aria-label={favorite() ? "Remove from Favorites" : "Favorite"}
            title={favorite() ? "Remove from Favorites" : "Favorite"}
            aria-pressed={favorite() ? "true" : "false"}
            aria-busy={pending() ? "true" : undefined}
            disabled={pending()}
            onClick={() => void toggle()}
          >
            <Star size={17} fill={favorite() ? "currentColor" : "none"} aria-hidden="true" />
          </button>
          <a
            class={["ui-button ui-button--text ui-button--compact", styles.read]}
            href={href()}
            aria-label={draft() ? "Continue Editing" : "Read in Reader"}
          >
            <Show
              when={draft()}
              fallback={
                <>
                  <BookOpen size={16} aria-hidden="true" />
                  <span>Read</span>
                </>
              }
            >
              <Pencil size={16} aria-hidden="true" />
              <span>Continue Editing</span>
            </Show>
          </a>
          <button
            type="button"
            class="ui-button ui-button--quiet ui-button--compact ui-button--icon"
            popovertarget={menuId}
            aria-label={`More actions for ${title()}`}
            aria-busy={downloading() ? "true" : undefined}
            title="More actions"
          >
            <Ellipsis size={19} aria-hidden="true" />
          </button>
          <section
            id={menuId}
            ref={menu}
            class={["ui-dropdown ui-dropdown--menu", styles.actionMenu]}
            popover="auto"
            aria-label={`Actions for ${title()}`}
          >
            <Show when={!draft()}>
              <a
                class="ui-button ui-button--quiet ui-button--compact"
                href={`${href()}/edit`}
                onClick={() => menu.hidePopover()}
              >
                <Pencil size={16} aria-hidden="true" />
                Edit article
              </a>
              <Show when={recording()}>
                <button
                  type="button"
                  class="ui-button ui-button--quiet ui-button--compact"
                  disabled={downloading()}
                  onClick={() => void download()}
                >
                  <Download size={16} aria-hidden="true" />
                  {downloading() ? "Downloading audio…" : "Download Audio"}
                </button>
              </Show>
            </Show>
            <button
              type="button"
              class="ui-button ui-button--quiet ui-button--compact ui-button--danger"
              disabled={pending()}
              onClick={remove}
            >
              <Trash2 size={16} aria-hidden="true" />
              {draft() ? "Delete draft" : "Delete article"}
            </button>
          </section>
        </div>
      </div>
      <Show when={pending() || failed() || downloadError() || props.deleteFailed}>
        <div class={styles.feedback}>
          <Show when={pending()}>
            <p role="status">Updating favorite…</p>
          </Show>
          <Show when={failed()}>
            <p role="alert">Could not update favorite. Try again.</p>
          </Show>
          <Show when={downloadError()}>
            <p role="alert">{downloadError()}</p>
          </Show>
          <Show when={props.deleteFailed}>
            <p role="alert">Could not delete this article. Try again.</p>
          </Show>
        </div>
      </Show>
    </article>
  );
}
