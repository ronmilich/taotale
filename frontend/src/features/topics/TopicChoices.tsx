import { Check } from "@lucide/solid";
import { For, Show } from "solid-js";
import type { Topic } from "../../api/client";
import TopicChip from "./TopicChip";
import styles from "./Topics.module.css";

export default function TopicChoices(props: {
  topics?: Topic[];
  selected: readonly string[];
  limit?: number;
  chips?: boolean;
  change: (ids: string[]) => void;
}) {
  return (
    <div class={[styles.choices, { [styles.chipChoices]: props.chips }]}>
      <For each={props.topics} keyed={(topic) => topic.id}>
        {(item) => {
          const checked = () => props.selected.includes(item().id);
          return (
            <label>
              <input
                type="checkbox"
                checked={checked()}
                disabled={
                  !checked() && props.limit !== undefined && props.selected.length >= props.limit
                }
                onChange={(event) =>
                  props.change(
                    event.currentTarget.checked
                      ? [...props.selected, item().id]
                      : props.selected.filter((id) => id !== item().id),
                  )
                }
              />
              <TopicChip
                name={item().name}
                colors={item().colors}
                icon={
                  <Show when={props.chips && checked()}>
                    <Check size={13} aria-hidden="true" />
                  </Show>
                }
              />
            </label>
          );
        }}
      </For>
    </div>
  );
}
