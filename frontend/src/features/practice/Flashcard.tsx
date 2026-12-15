import { For, Show } from "solid-js";
import type { PracticeRating, PracticeSession } from "../../api/client";
import { directions } from "./setup";
import styles from "./Practice.module.css";

export const ratings = [
  { value: "AGAIN", label: "Again", hint: "Missed it" },
  { value: "HARD", label: "Hard", hint: "With effort" },
  { value: "GOOD", label: "Good", hint: "Normal effort" },
  { value: "EASY", label: "Easy", hint: "Effortless" },
] as const;

export type Assessment = PracticeRating | "reveal" | "undo";

export function shortcut(event: KeyboardEvent): Assessment | undefined {
  if (
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.repeat ||
    event.shiftKey ||
    !(event.target instanceof HTMLElement) ||
    event.target.isContentEditable ||
    event.target.closest(
      'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],dialog,[role="dialog"]',
    ) ||
    document.querySelector(
      'dialog[open],[aria-modal="true"],[role="dialog"]:not([hidden]),:popover-open',
    ) ||
    window.getSelection()?.isCollapsed === false
  )
    return;
  if (event.key === " " && !event.target.closest('button,a,[role="button"]')) return "reveal";
  if (event.key.toLowerCase() === "u") return "undo";
  if (/^[1-4]$/.test(event.key)) return ratings[Number(event.key) - 1].value;
}

export function UndoButton(props: { disabled: boolean; undo: () => void }) {
  return (
    <button
      type="button"
      class="ui-button"
      aria-keyshortcuts="U"
      disabled={props.disabled}
      onClick={() => props.undo()}
    >
      Undo <kbd aria-hidden="true">U</kbd>
    </button>
  );
}

export default function Flashcard(props: {
  session: PracticeSession;
  language: string;
  disabled: boolean;
  revealing: boolean;
  assess: (choice: Assessment) => void;
  end: () => void;
}) {
  const attempt = () => props.session.currentAttempt!;
  const progress = () => props.session.progress;
  const recognition = () => attempt().direction === "RECOGNITION";
  const answer = () => {
    const current = attempt();
    return current.phase === "REVEALED" ? current : props.revealing ? current.onReveal : null;
  };
  return (
    <>
      <header class={styles.row}>
        <div>
          <p class="ui-label--section">{props.language}</p>
          <p>
            {progress().ratedInitial} of {progress().initialSize} initial cards rated ·{" "}
            {progress().pendingRetries} pending{" "}
            {progress().pendingRetries === 1 ? "retry" : "retries"}
          </p>
        </div>
        <button
          class="ui-button"
          type="button"
          disabled={props.disabled}
          onClick={() => props.end()}
        >
          End Session
        </button>
      </header>
      <section class={[styles.panel, styles.card]} aria-label="Flashcard">
        <div class={styles.row}>
          <span class="ui-badge">
            {directions.find((d) => d.value === attempt().direction)?.label}
          </span>
          <Show when={attempt().kind !== "INITIAL"}>
            <strong>{attempt().kind === "RETRY_1" ? "Retry 1" : "Retry 2"}</strong>
          </Show>
        </div>
        <div class={styles.prompt} aria-live="polite" aria-atomic="true">
          <h1 lang={recognition() ? props.session.languageCode : undefined}>{attempt().prompt}</h1>
          <div class={styles.answer}>
            <Show when={answer()}>
              {(value) => (
                <>
                  <p lang={recognition() ? undefined : props.session.languageCode}>
                    {value().answer}
                  </p>
                  <Show when={value().reading}>
                    <p class={styles.reading}>{value().reading}</p>
                  </Show>
                </>
              )}
            </Show>
          </div>
        </div>
        <div class={styles.controls}>
          <Show
            when={answer()}
            fallback={
              <button
                type="button"
                class="ui-button ui-button--primary"
                aria-keyshortcuts="Space"
                disabled={props.disabled}
                onClick={() => props.assess("reveal")}
              >
                Reveal answer <kbd aria-hidden="true">Space</kbd>
              </button>
            }
          >
            <div class={styles.ratings} role="group" aria-label="Rate your recall">
              <For each={ratings}>
                {(rating, index) => (
                  <button
                    type="button"
                    class="ui-button"
                    disabled={props.disabled || attempt().phase !== "REVEALED"}
                    aria-keyshortcuts={String(index() + 1)}
                    onClick={() => props.assess(rating.value)}
                  >
                    <span>
                      {rating.label} <kbd aria-hidden="true">{index() + 1}</kbd>
                    </span>
                    <small>{rating.hint}</small>
                  </button>
                )}
              </For>
            </div>
          </Show>
          <p class={styles.hint}>
            {answer()
              ? "Choose Again unless you recalled the essential answer on your own."
              : recognition()
                ? "Recall the meaning before revealing the answer."
                : "Recall the word before revealing the answer."}
          </p>
        </div>
      </section>
      <div class={styles.undo}>
        <Show when={props.session.undoAttemptId && !answer()}>
          <UndoButton disabled={props.disabled} undo={() => props.assess("undo")} />
        </Show>
      </div>
    </>
  );
}
