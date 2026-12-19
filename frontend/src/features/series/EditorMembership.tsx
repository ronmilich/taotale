import { useLocation } from "@solidjs/router";
import { createSignal, Show } from "solid-js";
import { getItem, type Item } from "../../api/client";
import { MembershipActions, MembershipDialog } from "./Membership";
import styles from "./Series.module.css";

export default function EditorMembership(props: {
  item: Item;
  disabled: boolean;
  update: (series: Item["series"]) => void;
}) {
  const location = useLocation();
  const [dialog, setDialog] = createSignal<"change" | "remove">();
  const [failed, setFailed] = createSignal(false);
  let menu!: HTMLDivElement;
  async function refresh() {
    const id = props.item.id;
    try {
      const item = await getItem(id, AbortSignal.timeout(15000));
      if (id === props.item.id) {
        props.update(item.series);
        setFailed(false);
      }
    } catch {
      setFailed(true);
    }
  }
  return (
    <div class={styles.actions}>
      <Show when={props.item.series}>
        {(s) => (
          <a href={"/series/" + s().id} state={JSON.stringify(location.state)}>
            {s().title} · Chapter {s().position}
          </a>
        )}
      </Show>
      <button
        type="button"
        class="ui-button ui-button--compact"
        disabled={props.disabled || failed()}
        popovertarget="editor-membership"
      >
        Series options
      </button>
      <div ref={menu} id="editor-membership" popover="auto" class="ui-dropdown ui-dropdown--menu">
        <MembershipActions
          member={props.item}
          open={(remove) => {
            menu.hidePopover();
            setDialog(remove ? "remove" : "change");
          }}
        />
      </div>
      <Show when={dialog()}>
        <MembershipDialog
          member={props.item}
          remove={dialog() === "remove"}
          close={() => setDialog(undefined)}
          refresh={refresh}
        />
      </Show>
      <Show when={failed()}>
        <p role="alert">
          Could not refresh membership.{" "}
          <button type="button" class="ui-button" onClick={() => void refresh()}>
            Retry
          </button>
        </p>
      </Show>
    </div>
  );
}
