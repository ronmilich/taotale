import { Ellipsis, GripVertical } from "@lucide/solid";
import { createSignal, createUniqueId, Show } from "solid-js";
import type { Chapter, SeriesSummary } from "../../api/client";
import { CardFavorite, difficultyLabels } from "../library/CardParts";
import { useFavorite } from "../library/useFavorite";
import { useReadingStatus } from "../library/useReadingStatus";
import ReadingStatusControl from "../library/ReadingStatusControl";
import { formatTime } from "../reader/playback";
import { MembershipActions, MembershipDialog } from "./Membership";
import type { useReorder } from "./useReorder";
import styles from "./Series.module.css";

export default function ChapterRow(props: {
  chapter: Chapter;
  index: number;
  series: SeriesSummary;
  state: string;
  managing: boolean;
  blocked: boolean;
  busy: boolean;
  reorder: ReturnType<typeof useReorder>;
  remove: (chapter: Chapter) => Promise<void>;
  refresh: () => Promise<boolean>;
}) {
  const id = () => props.chapter.itemId;
  const item = () => ({
    id: id(),
    isFavorite: props.chapter.isFavorite,
    readingStatus: props.chapter.readingStatus,
  });
  const favorite = useFavorite(item, () => props.refresh());
  const reading = useReadingStatus(item, () => void props.refresh());
  const title = () => props.chapter.title?.trim() || "Untitled draft";
  const draft = () => props.chapter.publicationStatus === "draft";
  const edit = () => (draft() ? "/create?draftId=" + id() : "/items/" + id() + "/edit");
  const member = () => ({
    id: id(),
    title: props.chapter.title,
    languageCode: props.series.languageCode,
    series: {
      id: props.series.id,
      title: props.series.title,
      version: props.series.version,
      position: props.chapter.position,
    },
  });
  const [dialog, setDialog] = createSignal<"change" | "remove">();
  const menuId = createUniqueId();
  let menu!: HTMLDivElement;
  const picked = () => props.reorder.picked();
  const target = () => picked()?.to === props.index && picked()?.id !== id();
  return (
    <li
      class={styles.row}
      data-chapter-index={props.index}
      data-picked={picked()?.id === id() ? "true" : undefined}
      data-drop={target() ? (picked()!.from < props.index ? "after" : "before") : undefined}
    >
      <Show when={props.managing}>
        <button
          type="button"
          class={["ui-button ui-button--quiet ui-button--icon", styles.handle]}
          aria-label={"Reorder chapter " + (props.index + 1) + ", " + title()}
          aria-describedby="reorder-help"
          aria-pressed={picked()?.id === id() ? "true" : "false"}
          aria-disabled={props.busy ? "true" : "false"}
          id={"move-" + id()}
          onPointerDown={(e) => props.reorder.down(e, id(), props.index)}
          onPointerMove={(e) => props.reorder.move(e)}
          onPointerUp={(e) => props.reorder.up(e)}
          onPointerCancel={(e) => props.reorder.lost(e)}
          onLostPointerCapture={(e) => props.reorder.lost(e)}
          onClick={(e) => props.reorder.click(e, id(), props.index)}
          onKeyDown={(e) => props.reorder.key(e, id())}
        >
          <GripVertical size={20} aria-hidden="true" />
        </button>
      </Show>
      <div class={styles.chapter}>
        <a
          href={draft() ? edit() : "/items/" + id()}
          state={props.state}
          lang={props.series.languageCode}
        >
          {props.index + 1}. {title()}
        </a>
        <div class={styles.info}>
          <Show when={props.chapter.difficulty}>{(d) => <span>{difficultyLabels[d()]}</span>}</Show>
          <Show when={!draft()}>
            {props.chapter.durationMs ? formatTime(props.chapter.durationMs) : "Audio unavailable"}
          </Show>
          <Show when={props.series.suggestedItemId === id()}>
            <span class="ui-badge">Suggested</span>
          </Show>
        </div>
      </div>
      <div class={styles.actions}>
        <ReadingStatusControl control={reading} />
        <CardFavorite inline control={favorite} />
        <Show when={favorite.failed()}>
          <span class={styles.error} role="alert">
            Favorite failed. Try again.
          </span>
        </Show>
        <Show when={props.managing}>
          <button
            type="button"
            class="ui-button ui-button--quiet ui-button--icon"
            disabled={props.blocked}
            aria-label={"Manage chapter " + (props.index + 1)}
            popovertarget={menuId}
          >
            <Ellipsis size={18} aria-hidden="true" />
          </button>
          <div id={menuId} ref={menu} class="ui-dropdown ui-dropdown--menu" popover="auto">
            <a
              class="ui-button ui-button--quiet ui-button--compact"
              state={props.state}
              href={edit()}
            >
              Edit {draft() ? "draft" : "article"}
            </a>
            <MembershipActions
              member={member()}
              disabled={props.blocked}
              open={(remove) => {
                menu.hidePopover();
                setDialog(remove ? "remove" : "change");
              }}
            />
            <button
              type="button"
              disabled={props.blocked}
              class="ui-button ui-button--danger ui-button--quiet ui-button--compact"
              onClick={() => {
                menu.hidePopover();
                void props.remove(props.chapter);
              }}
            >
              Delete item
            </button>
          </div>
          <Show when={dialog()}>
            <MembershipDialog
              member={member()}
              remove={dialog() === "remove"}
              close={() => setDialog(undefined)}
              refresh={props.refresh}
            />
          </Show>
        </Show>
      </div>
    </li>
  );
}
