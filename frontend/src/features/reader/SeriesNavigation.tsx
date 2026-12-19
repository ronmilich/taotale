import { BookOpen, ChevronDown, ChevronLeft, ChevronRight } from "@lucide/solid";
import { For, Show, createSignal, createUniqueId, flush } from "solid-js";
import type { Item } from "../../api/client";
import styles from "./SeriesNavigation.module.css";

type Context = NonNullable<Item["seriesContext"]>;
type Chapter = Context["chapters"][number];
type Props = { context: Context; library: string };

function name(chapter: Chapter) {
  return (
    chapter.title?.trim() ||
    (chapter.publicationStatus === "draft" ? "Untitled draft" : "Untitled article")
  );
}

function Picker(props: Props) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let panel!: HTMLElement;
  let trigger!: HTMLButtonElement;
  function toggle() {
    const visible = panel.matches(":popover-open");
    setOpen(visible);
    if (!visible) return;
    flush();
    const current = panel.querySelector<HTMLElement>('[aria-current="page"]');
    current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: "center", inline: "nearest" });
  }
  function keys(event: KeyboardEvent) {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const rows = Array.from(panel.querySelectorAll<HTMLElement>("a, [aria-current]"));
    const index = rows.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    const destination =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? rows.length - 1
          : index + (event.key === "ArrowUp" ? -1 : 1);
    rows[destination]?.focus();
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        popovertarget={id}
        aria-expanded={open() ? "true" : "false"}
        aria-controls={id}
        class="ui-button ui-button--compact"
      >
        Chapter {props.context.position} of {props.context.totalItems}
        <ChevronDown aria-hidden="true" size={15} />
      </button>
      <section
        ref={panel}
        popover="auto"
        id={id}
        aria-label="Choose a chapter"
        class={["ui-dropdown", styles.picker]}
        onToggle={toggle}
        onKeyDown={keys}
      >
        <Show when={open()}>
          <ol>
            <For each={props.context.chapters}>
              {(chapter) => {
                const title = chapter.position + ". " + name(chapter);
                if (chapter.position === props.context.position)
                  return (
                    <li>
                      <div tabindex={-1} aria-current="page">
                        <span>{title}</span>
                        <strong>Current</strong>
                      </div>
                    </li>
                  );
                if (chapter.publicationStatus === "draft")
                  return (
                    <li>
                      <div class={styles.draft}>
                        <span>{title}</span>
                        <span>Draft</span>
                      </div>
                    </li>
                  );
                return (
                  <li>
                    <a
                      href={"/items/" + chapter.id}
                      state={JSON.stringify({ library: props.library })}
                      onClick={() => {
                        panel.hidePopover();
                        trigger.focus({ preventScroll: true });
                      }}
                    >
                      {title}
                    </a>
                  </li>
                );
              }}
            </For>
          </ol>
        </Show>
      </section>
    </>
  );
}

function Neighbor(props: {
  chapter: Chapter | null;
  previous?: boolean;
  library: string;
  description?: string;
}) {
  const content = (
    <>
      <Show when={props.previous}>
        <ChevronLeft size={16} aria-hidden="true" />
      </Show>
      {props.previous ? "Previous" : "Next"}
      <Show when={!props.previous}>
        <ChevronRight size={16} aria-hidden="true" />
      </Show>
    </>
  );
  const classes = "ui-button ui-button--quiet ui-button--compact";
  return (
    <Show
      when={props.chapter?.publicationStatus === "published" && props.chapter}
      fallback={
        <button
          type="button"
          class={classes}
          disabled
          aria-describedby={props.chapter ? props.description : undefined}
        >
          {content}
        </button>
      }
    >
      {(chapter) => (
        <a
          class={classes}
          href={"/items/" + chapter().id}
          state={JSON.stringify({ library: props.library })}
          title={name(chapter())}
        >
          {content}
        </a>
      )}
    </Show>
  );
}

export function SeriesHeader(props: Props) {
  const previous = createUniqueId();
  const next = createUniqueId();
  return (
    <nav class={styles.header} aria-label="Series navigation">
      <a
        class={styles.parent}
        href={"/series/" + props.context.id}
        state={JSON.stringify({ library: props.library })}
      >
        <BookOpen size={17} aria-hidden="true" />
        {props.context.title}
      </a>
      <div class={styles.controls}>
        <Neighbor
          previous
          chapter={props.context.previousItem}
          library={props.library}
          description={previous}
        />
        <Picker context={props.context} library={props.library} />
        <Neighbor chapter={props.context.nextItem} library={props.library} description={next} />
      </div>
      <Show when={props.context.previousItem?.publicationStatus === "draft"}>
        <p id={previous}>The previous chapter is a draft.</p>
      </Show>
      <Show when={props.context.nextItem?.publicationStatus === "draft"}>
        <p id={next}>The next chapter is a draft.</p>
      </Show>
    </nav>
  );
}

export function SeriesFooter(props: Props) {
  return (
    <footer class={styles.footer}>
      <Show
        when={props.context.nextItem}
        fallback={
          <a
            href={"/series/" + props.context.id}
            state={JSON.stringify({ library: props.library })}
          >
            <BookOpen size={18} aria-hidden="true" />
            Series overview · {props.context.title}
          </a>
        }
      >
        {(chapter) => (
          <Show
            when={chapter().publicationStatus === "published"}
            fallback={<span>Chapter {chapter().position} is still a draft.</span>}
          >
            <a href={"/items/" + chapter().id} state={JSON.stringify({ library: props.library })}>
              Next chapter · {chapter().position}. {name(chapter())}
              <ChevronRight size={18} aria-hidden="true" />
            </a>
          </Show>
        )}
      </Show>
    </footer>
  );
}
