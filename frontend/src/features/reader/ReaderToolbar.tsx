import { Eye, EyeOff, Minus, Plus } from "@lucide/solid";
import { For, Show, createEffect, createSignal, createUniqueId } from "solid-js";
import { usePreferences } from "../../preferences/Preferences";
import {
  defaultTypography,
  readerFaces,
  readerSizes,
  readerSpacing,
  readerWeights,
  type ToolbarPatch,
} from "../../preferences/storage";
import styles from "./ReaderArticle.module.css";

function Choices<T extends number | string>(props: {
  label: string;
  options: readonly T[];
  labelFor: (value: T) => string;
  value: T;
  choose: (value: T) => void;
}) {
  const id = createUniqueId();
  return (
    <div class={styles.setting}>
      <span id={id}>{props.label}</span>
      <div class={styles.wordFilters} role="radiogroup" aria-labelledby={id}>
        <For each={props.options}>
          {(value) => (
            <label>
              <input
                type="radio"
                name={id}
                value={value}
                checked={props.value === value}
                onChange={() => props.choose(value)}
              />
              {props.labelFor(value)}
            </label>
          )}
        </For>
      </div>
    </div>
  );
}

const icon = "ui-button ui-button--quiet ui-button--toggle ui-button--icon";

export default function ReaderToolbar(props: {
  change: (patch: ToolbarPatch) => void;
  dockTop: () => number;
}) {
  const preferences = usePreferences();
  const toolbar = () => preferences.reader().toolbar;
  const visible = () => toolbar().showVocabulary;
  const sizeIndex = () => readerSizes.indexOf(toolbar().fontSize);
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  let panel!: HTMLElement;
  let group!: HTMLDivElement;

  function position() {
    // Client rectangles include CSS zoom, while inline dimensions use unscaled CSS pixels.
    const zoom = panel.currentCSSZoom || 1;
    const anchor = group.getBoundingClientRect();
    const bottom = props.dockTop() / zoom - 8;
    const below = Math.max(8, anchor.bottom / zoom + 4);
    const above = Math.min(bottom, anchor.top / zoom - 4);
    const flip = bottom - below < panel.scrollHeight + 2 && above - 8 > bottom - below;
    panel.style.maxHeight = Math.max(80, flip ? above - 8 : bottom - below) + "px";
    panel.style.top = Math.max(8, flip ? above - panel.offsetHeight : below) + "px";
    panel.style.left =
      Math.max(8, Math.min(anchor.right, window.innerWidth - 8) / zoom - panel.offsetWidth) + "px";
  }

  createEffect(open, (showing) => {
    if (!showing) return;
    position();
    function escape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector("dialog:modal")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      panel.hidePopover();
      trigger.focus({ preventScroll: true });
    }
    window.addEventListener("keydown", escape, true);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position);
    };
  });

  return (
    <>
      <div class={styles.toolbar} ref={group}>
        <button
          ref={trigger}
          type="button"
          class={[icon, styles.icon]}
          aria-label="Reading appearance"
          title="Reading appearance"
          popovertarget={id}
          aria-controls={id}
          aria-expanded={open() ? "true" : "false"}
        >
          Aa
        </button>
        <section
          ref={panel}
          id={id}
          popover="auto"
          class={["ui-dropdown", styles.appearance]}
          aria-label="Reading appearance"
          onToggle={(event) => setOpen(event.newState === "open")}
        >
          <div class={styles.panelHeader}>
            <h2>Reading appearance</h2>
            <button
              type="button"
              class="ui-button ui-button--text ui-button--compact"
              onClick={() => props.change(defaultTypography)}
            >
              Reset
            </button>
          </div>
          <div class={styles.setting}>
            Text size
            <div class={styles.panelHeader}>
              <button
                type="button"
                class="ui-button ui-button--compact ui-button--icon"
                aria-label="Decrease text size"
                disabled={sizeIndex() === 0}
                onClick={() => props.change({ fontSize: readerSizes[sizeIndex() - 1] })}
              >
                <Minus size={16} aria-hidden="true" />
              </button>
              <output aria-live="polite">{toolbar().fontSize} px</output>
              <button
                type="button"
                class="ui-button ui-button--compact ui-button--icon"
                aria-label="Increase text size"
                disabled={sizeIndex() === readerSizes.length - 1}
                onClick={() => props.change({ fontSize: readerSizes[sizeIndex() + 1] })}
              >
                <Plus size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
          <Choices
            label="Typeface"
            options={readerFaces}
            value={toolbar().fontFamily}
            labelFor={(face) => (face === "serif" ? "Serif" : "Sans")}
            choose={(fontFamily) => props.change({ fontFamily })}
          />
          <Choices
            label="Weight"
            options={readerWeights}
            value={toolbar().fontWeight}
            labelFor={(weight) => (weight === 400 ? "Regular" : "Bold")}
            choose={(fontWeight) => props.change({ fontWeight })}
          />
          <Choices
            label="Line spacing"
            options={readerSpacing}
            value={toolbar().lineHeight}
            labelFor={String}
            choose={(lineHeight) => props.change({ lineHeight })}
          />
        </section>
        <button
          type="button"
          class={[icon, styles.icon]}
          aria-label="Vocabulary highlights"
          title={visible() ? "Hide vocabulary highlights" : "Show vocabulary highlights"}
          aria-pressed={visible() ? "true" : "false"}
          onPointerDown={(event) => {
            if (event.button === 0 && window.getSelection()?.toString()) event.preventDefault();
          }}
          onClick={() => props.change({ showVocabulary: !visible() })}
        >
          <Show when={visible()} fallback={<EyeOff size={19} aria-hidden="true" />}>
            <Eye size={19} aria-hidden="true" />
          </Show>
        </button>
      </div>
      <Show when={preferences.readerSessionOnly()}>
        <p role="status">Changes apply to this session only.</p>
      </Show>
    </>
  );
}
