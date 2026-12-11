import type { JSX } from "@solidjs/web";
import { For, Show, createSignal } from "solid-js";
import type { VocabularyImportEntry } from "../../api/client";
import { metadata, readingLabel } from "../vocabulary/words";
import { entryValues, type ReviewRow } from "./review";
import styles from "./Import.module.css";

type Metadata = (typeof metadata)[number]["name"];
type Mode = "omit" | "clear" | "value";
type Field = { mode: Mode; text: string };

export default function ReviewEditor(props: {
  row: ReviewRow;
  raw: string;
  language: string;
  busy: boolean;
  error: string;
  save: (entry: VocabularyImportEntry) => void;
  cancel: () => void;
}) {
  const initial = () => entryValues(props.raw);
  const [word, setWord] = createSignal(() => {
    const value = initial().word;
    return typeof value === "string" ? value : "";
  });
  const [fields, setFields] = createSignal(() => {
    const values = initial();
    return Object.fromEntries(
      metadata.map(({ name }) => {
        const value = values[name];
        const field: Field =
          typeof value === "string"
            ? { mode: "value", text: value }
            : { mode: value === null ? "clear" : "omit", text: "" };
        return [name, field];
      }),
    ) as Record<Metadata, Field>;
  });
  const [submitted, setSubmitted] = createSignal(false);
  function editField(name: Metadata, change: Partial<Field>) {
    setFields((old) => ({ ...old, [name]: { ...old[name], ...change } }));
  }
  const submit: JSX.EventHandler<HTMLFormElement, SubmitEvent> = (event) => {
    event.preventDefault();
    const entry: VocabularyImportEntry = { word: word() };
    for (const { name } of metadata) {
      const field = fields()[name];
      if (field.mode === "value") entry[name] = field.text;
      if (field.mode === "clear") entry[name] = null;
    }
    setSubmitted(true);
    props.save(entry);
  };
  return (
    <form class={styles.edit} onSubmit={submit}>
      <h3 tabindex="-1" ref={(el) => queueMicrotask(() => el.focus())}>
        Edit row {props.row.rowId + 1}
      </h3>
      <Show when={props.row.issues.length}>
        <ul class={styles.issues}>
          <For each={props.row.issues}>
            {(issue) => (
              <li>
                {issue.path} {issue.message}
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={props.row.duplicate}>
        {(duplicate) => (
          <p>
            Existing word <strong>{duplicate().entry.word}</strong>
          </p>
        )}
      </Show>
      <fieldset class="ui-fieldset" disabled={props.busy}>
        <label class="ui-field">
          <span class="ui-label">Word or phrase</span>
          <input
            class="ui-input"
            value={word()}
            readonly={Boolean(props.row.duplicate)}
            onInput={(event) => setWord(event.currentTarget.value)}
          />
        </label>
        <For each={metadata}>
          {({ name, label }) => {
            const title = () => (name === "reading" ? readingLabel(props.language) : label);
            const current = () => props.row.duplicate?.entry[name];
            return (
              <div class={styles.editField}>
                <label class="ui-field">
                  <span class="ui-label">{title()} action</span>
                  <select
                    class="ui-select"
                    value={fields()[name].mode}
                    onChange={(event) =>
                      editField(name, { mode: event.currentTarget.value as Mode })
                    }
                  >
                    <option value="omit">Omit field</option>
                    <option value="clear">Clear value</option>
                    <option value="value">Supply value</option>
                  </select>
                </label>
                <Show when={props.row.duplicate}>
                  <p class={styles.current}>
                    Existing {title().toLowerCase()} <span>{current() ?? "Not set"}</span>
                  </p>
                </Show>
                <Show when={fields()[name].mode === "value"}>
                  <label class="ui-field">
                    <span class="ui-label">{title()} value</span>
                    <textarea
                      class="ui-input"
                      rows={2}
                      value={fields()[name].text}
                      onInput={(event) => editField(name, { text: event.currentTarget.value })}
                    />
                  </label>
                </Show>
              </div>
            );
          }}
        </For>
        <Show when={submitted() && props.error}>
          <p role="alert">{props.error}</p>
        </Show>
        <div class={styles.actions}>
          <button class="ui-button ui-button--primary" type="submit">
            Apply edits
          </button>
          <button class="ui-button" type="button" onClick={() => props.cancel()}>
            Cancel edit
          </button>
        </div>
      </fieldset>
      <Show when={props.busy}>
        <p role="status">Reviewing changes…</p>
      </Show>
    </form>
  );
}
