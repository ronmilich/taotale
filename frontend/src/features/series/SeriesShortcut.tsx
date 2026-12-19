import { BookOpen } from "@lucide/solid";
import { useNavigate } from "@solidjs/router";
import { createSignal, onCleanup, Show } from "solid-js";
import { ApiError, getSeries, type SeriesSummary } from "../../api/client";
import { difficultyLabels } from "../library/CardParts";
import styles from "../library/Library.module.css";

const actions = { new: "Start reading", in_progress: "Continue reading", completed: "Read again" };

export function difficulty(range: SeriesSummary["difficultyRange"]) {
  if (!range) return "Unspecified";
  const low = difficultyLabels[range.min];
  return range.min === range.max ? low : `${low}–${difficultyLabels[range.max]}`;
}

export default function SeriesShortcut(props: {
  series: SeriesSummary;
  refresh: () => Promise<unknown>;
  returnTo: string;
  primary?: boolean;
  disabled?: boolean;
}) {
  const navigate = useNavigate();
  const returnState = () => ({ library: props.returnTo });
  const [opening, setOpening] = createSignal(false);
  const label = () => {
    const status = props.series.readingStatus;
    return status && (opening() ? "Opening…" : actions[status]);
  };
  const [message, setMessage] = createSignal("");
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());

  async function openReader() {
    const { id, suggestedItemId } = props.series;
    if (!suggestedItemId || opening() || props.disabled) return;
    setOpening(true);
    setMessage("");
    try {
      // Recheck only this shortcut on activation. A moved or deleted chapter
      // may still have a perfectly valid standalone Reader URL.
      const latest = await getSeries(
        id,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
      );
      if (lifetime.signal.aborted) return;
      if (latest.series.suggestedItemId !== suggestedItemId) {
        setMessage("The suggested chapter changed. Review the updated Series.");
        await props.refresh();
        return;
      }
      navigate(`/items/${suggestedItemId}`, { state: returnState() });
    } catch (error) {
      if (lifetime.signal.aborted) return;
      setMessage("Could not open this chapter. Open Series or try again.");
      if (error instanceof ApiError && error.status === 404) await props.refresh();
    } finally {
      if (!lifetime.signal.aborted) setOpening(false);
    }
  }

  return (
    <>
      <Show when={label()}>
        {(action) => (
          <button
            type="button"
            aria-label={action()}
            title={props.primary ? undefined : action()}
            aria-busy={opening() ? "true" : undefined}
            class={
              props.primary
                ? "ui-button ui-button--primary"
                : ["ui-button ui-button--text ui-button--compact ui-button--icon", styles.read]
            }
            disabled={props.disabled || opening()}
            onClick={() => void openReader()}
          >
            <BookOpen size={props.primary ? 16 : 18} aria-hidden="true" />
            {props.primary && action()}
          </button>
        )}
      </Show>
      <Show when={message()}>
        <p role="alert">{message()}</p>
      </Show>
    </>
  );
}
