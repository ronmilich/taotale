import { createSignal, For, Show } from "solid-js";
import { ApiError, appendChapters, type SeriesSummary } from "../../api/client";
import Candidates, { type Candidate } from "./Candidates";
import SeriesDialog from "./SeriesDialog";
import styles from "./Series.module.css";

export default function AddItemsDialog(props: {
  series: SeriesSummary;
  close: () => void;
  refresh: () => Promise<boolean>;
  blocked: boolean;
}) {
  const [selection, setSelection] = createSignal<Candidate[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [attempt, setAttempt] = createSignal(1);
  const remove = (id: string) => setSelection((items) => items.filter((item) => item.id !== id));
  async function submit() {
    if (!selection().length || busy() || props.blocked) return;
    setBusy(true);
    setError("");
    try {
      await appendChapters(props.series.id, {
        expectedVersion: props.series.version,
        itemIds: selection().map((item) => item.id),
      });
      await props.refresh();
      props.close();
    } catch (error) {
      await props.refresh();
      setAttempt((n) => n + 1);
      setError(
        error instanceof ApiError && error.status < 500
          ? "No items added. The Series or selection changed. Remove any unavailable items and review your selection."
          : "Could not confirm the addition. Check the latest chapters before reapplying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <SeriesDialog title="Add existing items" busy={busy()} close={props.close}>
      <p>Choose standalone items in the order to append to “{props.series.title}”.</p>
      <fieldset class={styles.fields} disabled={busy()}>
        <Candidates
          revision={attempt()}
          items
          language={props.series.languageCode}
          render={(item) => (
            <label class={styles.choice}>
              <input
                type="checkbox"
                checked={selection().some((s) => s.id === item.id)}
                onChange={(e) =>
                  e.currentTarget.checked
                    ? setSelection((items) => [...items, item])
                    : remove(item.id)
                }
              />
              <span>{item.title}</span>
              <small>{item.status === "draft" ? "Draft" : "Published"}</small>
            </label>
          )}
        />
        <Show when={selection().length}>
          <div class={styles.selection} aria-label="Selection order">
            <For each={selection()}>
              {(item, index) => (
                <button
                  type="button"
                  class="ui-button ui-button--compact"
                  aria-label={"Deselect " + item.title}
                  onClick={() => remove(item.id)}
                >
                  {index() + 1}. {item.title} ×
                </button>
              )}
            </For>
          </div>
        </Show>
      </fieldset>
      <Show when={error()}>
        <p class={styles.error} role="alert">
          {error()}
        </p>
      </Show>
      <div class={styles.bar}>
        <span role="status">{selection().length} selected</span>
        <button
          type="button"
          class="ui-button ui-button--primary"
          disabled={!selection().length || busy() || props.blocked}
          onClick={() => void submit()}
        >
          {busy() ? "Adding…" : "Add to Series"}
        </button>
      </div>
    </SeriesDialog>
  );
}
