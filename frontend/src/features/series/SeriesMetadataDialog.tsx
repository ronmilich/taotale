import { createMemo, createSignal, For, Show, untrack } from "solid-js";
import {
  ApiError,
  createSeries,
  updateSeries,
  getSeries,
  type SeriesSummary,
  type SeriesMetadata,
} from "../../api/client";
import { usePreferences } from "../../preferences/Preferences";
import CoverPicker from "../editor/CoverPicker";
import { textLimits, textLength } from "../editor/draft";
import TopicPicker from "../topics/TopicPicker";
import { useTopics } from "../topics/TopicsProvider";
import SeriesDialog from "./SeriesDialog";
import styles from "./Series.module.css";

type Props = (
  | { mode: "create"; languageCode: SeriesMetadata["languageCode"] }
  | { mode: "edit"; series: SeriesSummary; refresh: () => Promise<unknown> }
) & {
  close: () => void;
  saved: (result: SeriesSummary) => void;
};

export default function SeriesMetadataDialog(props: Props) {
  const preferences = usePreferences();
  const topics = useTopics();
  const initial = untrack(() => (props.mode === "edit" ? props.series : undefined));
  const initialLanguage = untrack(() =>
    props.mode === "create" ? props.languageCode : props.series.languageCode,
  );
  const ids = initial?.topics.map((t) => t.id) ?? [];
  const [language, setLanguage] = createSignal(initialLanguage);
  const [title, setTitle] = createSignal(initial?.title ?? "");
  const [description, setDescription] = createSignal(initial?.description ?? "");
  const [cover, setCover] = createSignal(initial?.coverImageId ?? null);
  const [selected, setSelected] = createSignal(ids);
  const [uploading, setUploading] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal("");
  const [latest, setLatest] = createSignal<SeriesSummary>();
  const changes = createMemo(() => ({
    ...(title() !== (initial?.title ?? "") && { title: title().trim() }),
    ...(description() !== (initial?.description ?? "") && { description: description() || null }),
    ...(cover() !== (initial?.coverImageId ?? null) && { coverImageId: cover() }),
    ...(selected().join() !== ids.join() && { topicIds: selected() }),
  }));
  const dirty = () => Object.keys(changes()).length > 0 || language() !== initialLanguage;
  let heading!: HTMLInputElement;
  let details!: HTMLTextAreaElement;
  let alert!: HTMLParagraphElement;
  function fail(message: string, field: HTMLElement = alert) {
    setError(message);
    queueMicrotask(() => field.focus());
  }
  async function submit() {
    if (saving() || uploading()) return;
    if (!title().trim()) return fail("Give the Series a title.", heading);
    for (const name of ["title", "description"] as const) {
      const value = name === "title" ? title() : description();
      const field = name === "title" ? heading : details;
      if (!value.isWellFormed() || value.includes("\0"))
        return fail("Remove unsupported characters.", field);
      if (textLength(name, value) > textLimits[name])
        return fail("Use at most " + textLimits[name] + " characters for the " + name + ".", field);
    }
    setError("");
    setSaving(true);
    try {
      const saved = initial
        ? await updateSeries(initial.id, {
            ...changes(),
            expectedVersion: latest()?.version ?? initial.version,
          })
        : await createSeries({ ...changes(), languageCode: language(), title: title().trim() });
      props.close();
      // Allow the dialog and its leave guard to unmount before navigation.
      const done = props.saved;
      queueMicrotask(() => done(saved));
    } catch (cause) {
      if (initial && cause instanceof ApiError && cause.status === 409) {
        try {
          const current = await getSeries(initial.id, AbortSignal.timeout(15000));
          setLatest(current.series);
          if (props.mode === "edit") await props.refresh();
          fail("This Series changed. Review the saved details before reapplying your edits.");
        } catch {
          fail("Could not load the changed Series. Your edits are still here. Try again.");
        }
      } else
        fail(
          cause instanceof ApiError
            ? cause.message
            : "Save unconfirmed. Check the Library before trying again.",
        );
    } finally {
      setSaving(false);
    }
  }
  return (
    <SeriesDialog
      title={initial ? "Edit Series details" : "New Series"}
      dirty={dirty()}
      busy={saving()}
      close={props.close}
    >
      <fieldset disabled={saving()} class={styles.fields}>
        <label class="ui-field ui-field--spaced">
          <span class="ui-label">Title</span>
          <input
            ref={heading}
            class="ui-input"
            autofocus
            required
            value={title()}
            onInput={(e) => setTitle(e.currentTarget.value)}
            aria-describedby="metadata-error"
          />
        </label>
        <label class="ui-field ui-field--spaced">
          <span class="ui-label">Language</span>
          <select
            class="ui-select"
            disabled={!!initial}
            value={language()}
            onChange={(e) => setLanguage(e.currentTarget.value as SeriesMetadata["languageCode"])}
          >
            <For each={preferences.languages()}>
              {(l) => (
                <option value={l.code} selected={l.code === language()}>
                  {l.displayName}
                </option>
              )}
            </For>
          </select>
        </label>
        <label class="ui-field ui-field--spaced">
          <span class="ui-label">Description (optional)</span>
          <textarea
            ref={details}
            class="ui-input"
            rows={2}
            value={description()}
            onInput={(e) => setDescription(e.currentTarget.value)}
          />
        </label>
        <div class={styles.extras}>
          <CoverPicker
            imageId={cover()}
            disabled={saving()}
            uploading={uploading()}
            setUploading={setUploading}
            change={setCover}
          />
          <TopicPicker topics={topics} selected={selected()} change={setSelected} />
        </div>
      </fieldset>
      <p ref={alert} id="metadata-error" role="alert" tabindex={-1} class={styles.error}>
        {error()}
      </p>
      <Show when={latest()}>
        {(s) => (
          <div>
            <strong>Latest saved details</strong>
            <p>
              {s().title} · {s().itemCount} chapters
            </p>
            <p>{s().description}</p>
            <p>
              {s()
                .topics.map((t) => t.name)
                .join(", ") || "No topics"}
            </p>
            <Show when={s().coverImageId !== initial?.coverImageId}>The cover changed.</Show>
          </div>
        )}
      </Show>
      <div class={styles.end}>
        <button
          type="button"
          class="ui-button ui-button--primary"
          onClick={() => void submit()}
          disabled={saving() || uploading() || (!!initial && !dirty())}
        >
          {saving()
            ? "Saving…"
            : latest()
              ? "Reapply changes"
              : initial
                ? "Save changes"
                : "Create Series"}
        </button>
      </div>
    </SeriesDialog>
  );
}
