import { useBeforeLeave } from "@solidjs/router";
import { createEffect, onCleanup, type ParentProps } from "solid-js";
import styles from "./Series.module.css";

export default function SeriesDialog(
  props: ParentProps<{
    title: string;
    busy: boolean;
    dirty?: boolean;
    close: () => void;
  }>,
) {
  let dialog!: HTMLDialogElement;
  const discard = () =>
    !props.busy && (!props.dirty || window.confirm("Discard your unsaved Series changes?"));
  useBeforeLeave((event) => {
    if (event.defaultPrevented || !dialog.open) return;
    if (!discard()) event.preventDefault();
    else props.close();
  });
  createEffect(
    () => props.dirty || props.busy,
    (warn) => {
      if (!warn) return;
      function prevent(event: BeforeUnloadEvent) {
        event.preventDefault();
        event.returnValue = true;
      }
      window.addEventListener("beforeunload", prevent);
      return () => window.removeEventListener("beforeunload", prevent);
    },
  );
  createEffect(
    () => true,
    () => {
      dialog.showModal();
    },
  );
  onCleanup(() => {
    dialog.close();
    // A successful move can remove the invoking row along with its popover.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        document.getElementById("manage-series")?.focus();
    });
  });
  return (
    <dialog
      ref={dialog}
      class={["ui-dialog", styles.dialog]}
      aria-label={props.title}
      onCancel={(event) => {
        event.preventDefault();
        if (discard()) props.close();
      }}
    >
      <div class={styles.stack}>
        <div class={styles.bar}>
          <h2>{props.title}</h2>
          <button
            type="button"
            class="ui-button ui-button--quiet ui-button--compact"
            disabled={props.busy}
            onClick={() => {
              if (discard()) props.close();
            }}
          >
            Cancel
          </button>
        </div>
        {props.children}
      </div>
    </dialog>
  );
}
