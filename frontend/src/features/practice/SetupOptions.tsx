import { For } from "solid-js";
import { directions, sizes, type Settings } from "./setup";
import styles from "./Practice.module.css";

export default function SetupOptions(props: {
  settings: Settings;
  change: (next: Settings) => void;
}) {
  return (
    <>
      <fieldset class="ui-fieldset">
        <legend>Direction</legend>
        <div class={styles.directions}>
          <For each={directions}>
            {(direction) => (
              <label>
                <input
                  type="radio"
                  name="direction"
                  checked={props.settings.direction === direction.value}
                  onChange={() => props.change({ ...props.settings, direction: direction.value })}
                />
                <span>
                  {direction.label}
                  <small>{direction.hint}</small>
                </span>
              </label>
            )}
          </For>
        </div>
      </fieldset>
      <fieldset class="ui-fieldset">
        <legend>Session size</legend>
        <div class={styles.sizes}>
          <For each={sizes}>
            {(size) => (
              <label>
                <input
                  type="radio"
                  name="size"
                  checked={props.settings.size === size}
                  onChange={() => props.change({ ...props.settings, size })}
                />
                {size === "ALL" ? "All" : size}
              </label>
            )}
          </For>
        </div>
      </fieldset>
    </>
  );
}
