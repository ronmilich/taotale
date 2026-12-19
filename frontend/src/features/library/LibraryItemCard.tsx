import { BookOpen, Download, Ellipsis, Pencil, Trash2 } from "@lucide/solid";
import { Show, createMemo, createSignal, createUniqueId } from "solid-js";
import { ApiError, downloadItemAudio, type LibraryItemSummary, type Topic } from "../../api/client";
import { CardCover, CardFavorite, CardText, CardTopics } from "./CardParts";
import { ReadingStatusLabel } from "./ReadingStatusControl";
import styles from "./Library.module.css";
import { useFavorite } from "./useFavorite";
import { MembershipActions, MembershipDialog } from "../series/Membership";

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
  const action = () => (draft() ? "Continue Editing" : "Read in Reader");
  const tags = createMemo(
    () => props.topics?.filter((topic) => props.item.topicIds.includes(topic.id)) ?? [],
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
      <CardText
        title={title()}
        language={props.item.title?.trim() ? props.item.languageCode : undefined}
        description={props.item.description}
        href={href()}
        returnTo={props.returnTo}
      >
        <Show when={props.item.series}>
          {(parent) => (
            <a
              class={styles.parent}
              href={`/series/${parent().id}`}
              state={returnState()}
              title={`${parent().title} · Chapter ${parent().position}`}
            >
              {parent().title} · Chapter {parent().position}
            </a>
          )}
        </Show>
      </CardText>
      <div class={styles.cardFooter}>
        <div class={styles.cardMeta}>
          <ReadingStatusLabel status={props.item.readingStatus} iconOnly />
          <CardTopics topics={tags()} />
        </div>
        <div class={styles.cardActions}>
          <CardFavorite control={favorite} />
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
          <a
            class={["ui-button ui-button--text ui-button--compact ui-button--icon", styles.read]}
            href={href()}
            state={returnState()}
            aria-label={action()}
            title={action()}
          >
            <Show when={draft()} fallback={<BookOpen size={18} aria-hidden="true" />}>
              <Pencil size={18} aria-hidden="true" />
            </Show>
          </a>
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
