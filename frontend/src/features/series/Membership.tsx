import { createSignal, Show, untrack } from "solid-js";
import { ApiError, getSeries, setItemSeries, type Destination, type Item } from "../../api/client";
import Candidates, { type Candidate } from "./Candidates";
import SeriesDialog from "./SeriesDialog";
import styles from "./Series.module.css";

export type Member = {
  id: string;
  title: string | null;
  languageCode: Destination["languageCode"];
  series?: (NonNullable<Item["series"]> & { version?: number }) | null;
};

export function MembershipActions(props: {
  member: Member;
  open: (remove: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <>
      <button
        type="button"
        class="ui-button ui-button--quiet ui-button--compact"
        disabled={props.disabled}
        onClick={() => props.open(false)}
      >
        {props.member.series ? "Move to Series" : "Add to Series"}
      </button>
      <Show when={props.member.series}>
        <button
          type="button"
          class="ui-button ui-button--quiet ui-button--compact"
          disabled={props.disabled}
          onClick={() => props.open(true)}
        >
          Remove from Series
        </button>
      </Show>
    </>
  );
}

export function MembershipDialog(props: {
  member: Member;
  remove: boolean;
  refresh: () => Promise<unknown>;
  close: () => void;
}) {
  // Keep the original preconditions through the confirmation even if a list refreshes.
  const item = untrack(() => ({
    ...props.member,
    series: props.member.series ? { ...props.member.series } : null,
  }));
  const source = item.series;
  const label = untrack(() => props.remove)
    ? "Remove from Series"
    : source
      ? "Move to Series"
      : "Add to Series";
  const [selected, setSelected] = createSignal<Candidate>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  async function confirm() {
    const destination = selected();
    if (busy() || error() || (!props.remove && !destination)) return;
    setBusy(true);
    try {
      // Ordinary Editor item summaries omit the parent's version.
      const version = source
        ? (source.version ??
          (await getSeries(source.id, AbortSignal.timeout(15000))).series.version)
        : null;
      await setItemSeries(item.id, {
        ...(source && version !== null
          ? { expectedSeriesId: source.id, expectedSourceVersion: version }
          : { expectedSeriesId: null, expectedSourceVersion: null }),
        ...(destination
          ? { seriesId: destination.id, expectedDestinationVersion: destination.version }
          : { seriesId: null, expectedDestinationVersion: null }),
      });
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status < 500
          ? "Membership changed or a Series is unavailable. Close and review the latest details before retrying."
          : "Could not confirm the change. Close and check the current membership before retrying.",
      );
      await props.refresh();
      setBusy(false);
      return;
    }
    await props.refresh();
    props.close();
  }
  return (
    <SeriesDialog title={label} busy={busy()} close={props.close}>
      <p>
        “{item.title?.trim() || "Untitled draft"}”{source ? " in “" + source.title + "”" : ""}
      </p>
      <Show
        when={!props.remove}
        fallback={
          <p>
            This item will remain in the Library as a standalone item with its recording, progress
            and vocabulary.
          </p>
        }
      >
        <p>Choose a Series in the same language. This item will become its last chapter.</p>
        <fieldset disabled={busy() || !!error()} class={styles.fields}>
          <Candidates
            language={item.languageCode}
            exclude={source?.id}
            render={(series) => (
              <label class={styles.choice}>
                <input
                  type="radio"
                  name="destination"
                  checked={selected()?.id === series.id}
                  onChange={() => setSelected(series)}
                />
                {series.title}
              </label>
            )}
          />
        </fieldset>
        <Show when={selected()}>{(s) => <p>Destination · {s().title}</p>}</Show>
      </Show>
      <Show when={error()}>
        <p role="alert" class={styles.error}>
          {error()}
        </p>
      </Show>
      <div class={styles.end}>
        <button
          type="button"
          class="ui-button ui-button--primary"
          disabled={busy() || !!error() || (!props.remove && !selected())}
          onClick={() => void confirm()}
        >
          {busy() ? "Saving…" : label}
        </button>
      </div>
    </SeriesDialog>
  );
}
