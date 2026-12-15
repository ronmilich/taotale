import { BookOpen, Download, Ellipsis, Pencil, Trash2 } from "@lucide/solid";
import { Show, createMemo, createSignal, createUniqueId } from "solid-js";
import { ApiError, downloadItemAudio, type LibraryItemSummary, type Topic } from "../../api/client";
import { formatTime } from "../reader/playback";
import { CardCover, CardFavorite, CardTopics, difficultyLabels } from "./CardParts";
import ReadingStatusControl from "./ReadingStatusControl";
import { useReadingStatus } from "./useReadingStatus";
import styles from "./Library.module.css";
import { useFavorite } from "./useFavorite";
import { MembershipActions, MembershipDialog } from "../series/Membership";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export default function LibraryItemCard(props: {
  item: LibraryItemSummary;
  returnTo: string;
  topics?: Topic[];
  refresh: () => Promise<unknown>;
  remove: (item: LibraryItemSummary) => void;
  deleteFailed: boolean;
}) {
  const returnState = () => JSON.stringify({ library: props.returnTo });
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
  const reading = useReadingStatus(
    () => props.item,
    () => void props.refresh(),
  );
  const favorite = useFavorite(
    () => props.item,
    () => props.refresh(),
  );
  const [downloading, setDownloading] = createSignal(false);
  const [downloadError, setDownloadError] = createSignal("");
  const [membership, setMembership] = createSignal<"change" | "remove">();
  const menuId = createUniqueId();
  let menu!: HTMLElement;
  const recording = () => props.item.audioAssetId;

  function remove() {
    menu.hidePopover();
    if (
      favorite.pending() ||
      !window.confirm(
        `Delete “${title()}”? ${props.item.series ? `This removes chapter ${props.item.series.position} from “${props.item.series.title}”. ` : ""}The article and any recording will be removed. Linked vocabulary entries will remain.`,
      )
    )
      return;
    props.remove(props.item);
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
      <CardCover image={props.item.coverImageId} />
      <div class={styles.cardMeta}>
        <div class={styles.metadata}>
          <Show when={!draft()}>
            <span class={["ui-badge", styles.publishedBadge]}>Published</span>
          </Show>
          <span>{difficulty()}</span>
          <ReadingStatusControl control={reading} />
        </div>
        <CardTopics topics={tags()} />
      </div>
      <div class={styles.articleText}>
        <Show when={props.item.series}>
          {(parent) => (
            <a class={styles.parent} href={`/series/${parent().id}`} state={returnState()}>
              {parent().title} · Chapter {parent().position}
            </a>
          )}
        </Show>
        <h2
          class={styles.cardTitle}
          lang={props.item.title?.trim() ? props.item.languageCode : undefined}
        >
          <a class={styles.titleLink} href={href()} state={returnState()}>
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
          <Show when={props.item.durationMs}>{(ms) => <span>{formatTime(ms())}</span>}</Show>
          <Show when={!draft() && !recording()}>
            <span>Audio unavailable</span>
          </Show>
        </div>
        <div class={styles.cardActions}>
          <CardFavorite control={favorite} />
          <a
            class={["ui-button ui-button--text ui-button--compact", styles.read]}
            href={href()}
            state={returnState()}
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
                state={returnState()}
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
              disabled={favorite.pending()}
              onClick={remove}
            >
              <Trash2 size={16} aria-hidden="true" />
              {draft() ? "Delete draft" : "Delete article"}
            </button>
            <MembershipActions
              member={props.item}
              open={(remove) => {
                menu.hidePopover();
                setMembership(remove ? "remove" : "change");
              }}
            />
          </section>
          <Show when={membership()}>
            <MembershipDialog
              member={props.item}
              remove={membership() === "remove"}
              refresh={props.refresh}
              close={() => setMembership(undefined)}
            />
          </Show>
        </div>
      </div>
      <Show when={favorite.pending() || favorite.failed() || downloadError() || props.deleteFailed}>
        <div class={styles.feedback}>
          <Show when={favorite.pending()}>
            <p role="status">Updating favorite…</p>
          </Show>
          <Show when={favorite.failed()}>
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
