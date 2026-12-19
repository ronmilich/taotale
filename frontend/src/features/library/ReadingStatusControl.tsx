import { ChevronDown, Circle, CircleCheck, CircleDashed, Clock3, FilePenLine } from "@lucide/solid";
import { For, Match, Show, Switch, createUniqueId } from "solid-js";
import type { ReadingStatus } from "../../api/client";
import type { useReadingStatus } from "./useReadingStatus";
import styles from "./ReadingStatusControl.module.css";

const labels = { new: "Not started", in_progress: "In progress", completed: "Completed" };
const choices = Object.keys(labels) as ReadingStatus[];

export function ReadingStatusLabel(props: {
  status: ReadingStatus | null;
  iconOnly?: boolean;
  availability?: "Empty" | "Draft only";
}) {
  const label = () => (props.status ? labels[props.status] : (props.availability ?? "Draft"));
  const size = () => (props.iconOnly ? 17 : 15);
  return (
    <span
      class={styles.label}
      data-status={props.status}
      role={props.iconOnly ? "img" : undefined}
      aria-label={props.iconOnly ? label() : undefined}
      title={props.iconOnly ? label() : undefined}
    >
      <Switch fallback={<FilePenLine size={size()} aria-hidden="true" />}>
        <Match when={!props.status && props.availability === "Empty"}>
          <CircleDashed size={size()} aria-hidden="true" />
        </Match>
        <Match when={props.status === "new"}>
          <Circle size={size()} aria-hidden="true" />
        </Match>
        <Match when={props.status === "in_progress"}>
          <Clock3 size={size()} aria-hidden="true" />
        </Match>
        <Match when={props.status === "completed"}>
          <CircleCheck size={size()} aria-hidden="true" />
        </Match>
      </Switch>
      {!props.iconOnly && label()}
    </span>
  );
}

export default function ReadingStatusControl(props: {
  control: ReturnType<typeof useReadingStatus>;
}) {
  const menuId = createUniqueId();
  let menu!: HTMLElement;
  let trigger!: HTMLButtonElement;
  return (
    <Show when={props.control.status()} fallback={<ReadingStatusLabel status={null} />}>
      {(current) => (
        <>
          <button
            type="button"
            ref={trigger}
            class={["ui-button ui-button--quiet ui-button--compact", styles.trigger]}
            popovertarget={menuId}
            aria-label={`Reading status: ${labels[current()]}`}
            aria-busy={props.control.pending() ? "true" : undefined}
          >
            <ReadingStatusLabel status={current()} />
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          <section
            id={menuId}
            ref={menu}
            popover="auto"
            aria-label="Set reading status"
            class={["ui-dropdown ui-dropdown--menu", styles.menu]}
          >
            <For each={choices}>
              {(choice) => (
                <button
                  type="button"
                  class="ui-button ui-button--quiet ui-button--compact"
                  aria-pressed={current() === choice ? "true" : "false"}
                  onClick={() => {
                    menu.hidePopover();
                    trigger.focus();
                    props.control.choose(choice);
                  }}
                >
                  <ReadingStatusLabel status={choice} />
                </button>
              )}
            </For>
          </section>
          <Show when={props.control.pending()}>
            <span role="status">Saving status…</span>
          </Show>
          <Show when={props.control.failure()}>
            {(failed) => (
              <span role="alert" class={styles.error}>
                {failed().uncertain
                  ? "Reading status unconfirmed."
                  : "Reading status wasn’t saved."}
                <button
                  type="button"
                  class="ui-button ui-button--text ui-button--compact"
                  onClick={props.control.retry}
                >
                  {failed().uncertain ? "Check status" : "Retry status"}
                </button>
              </span>
            )}
          </Show>
        </>
      )}
    </Show>
  );
}
