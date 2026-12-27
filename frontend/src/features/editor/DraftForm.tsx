import { ChevronDown, FileCog, FileText, NotebookPen, Volume2 } from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { For, Show, createEffect, createMemo, type ParentProps } from "solid-js";
import type { LearningLanguage } from "../../api/client";
import TopicPicker from "../topics/TopicPicker";
import type { useTopics } from "../topics/TopicsProvider";
import {
  applyTextareaEdit,
  difficulties,
  displayedText,
  replaceTextareaRange,
  textLength,
  textLimits,
  type DraftFields,
  type TextField,
} from "./draft";
import styles from "./DraftEditor.module.css";

type DraftFormProps = {
  values: DraftFields;
  errors: Partial<Record<keyof DraftFields, string>>;
  languages: LearningLanguage[] | undefined;
  languageError: boolean;
  retryLanguages: () => void;
  saved: boolean;
  revisionHref?: string;
  saving: boolean;
  audio: ParentProps["children"];
  cover: ParentProps["children"];
  topics: ReturnType<typeof useTopics>;
  update: <K extends keyof DraftFields>(name: K, value: DraftFields[K]) => void;
};

export function DraftForm(props: DraftFormProps) {
  const location = useLocation();
  let privateNotes!: HTMLDetailsElement;
  createEffect(
    () => props.errors.notes,
    (error) => {
      if (error) privateNotes.open = true;
    },
  );
  const languageName = createMemo(() => {
    const code = props.values.languageCode;
    return (
      props.languages?.find((language) => language.code === code)?.displayName ??
      (code === "ko-KR" ? "Korean" : "Mandarin Chinese")
    );
  });
  const flag = () =>
    props.values.languageCode === "zh-CN"
      ? "/assets/flags/cn.png"
      : props.values.languageCode === "ko-KR"
        ? "/assets/flags/kr.png"
        : undefined;

  return (
    <fieldset class="ui-fieldset" disabled={props.saving}>
      <div class={styles.columns}>
        <div class={styles.writing}>
          <section class={styles.paper} aria-labelledby="draft-content">
            <h2 class={styles.panelTitle} id="draft-content">
              <FileText size={17} aria-hidden="true" />
              Article content
            </h2>
            <div class="ui-field ui-field--spaced">
              <label class="ui-label ui-label--strong" for="draft-languageCode">
                Item language
              </label>
              <div class={styles.languageControl} data-flag={flag() ? "true" : undefined}>
                <Show when={flag()}>
                  {(src) => <img class={styles.languageFlag} src={src()} alt="" />}
                </Show>
                <Show
                  when={!props.saved}
                  fallback={
                    <input
                      class="ui-input ui-input--roomy"
                      id="draft-languageCode"
                      value={languageName()}
                      readonly
                    />
                  }
                >
                  <select
                    class="ui-select ui-select--full ui-input--roomy"
                    id="draft-languageCode"
                    value={props.values.languageCode}
                    disabled={!props.languages?.length}
                    aria-invalid={props.errors.languageCode ? "true" : undefined}
                    aria-describedby="draft-languageCode-message"
                    onChange={(event) =>
                      props.update(
                        "languageCode",
                        event.currentTarget.value as DraftFields["languageCode"],
                      )
                    }
                  >
                    <option value="">Choose a language</option>
                    <For each={props.languages}>
                      {(entry) => (
                        <option
                          value={entry.code}
                          selected={entry.code === props.values.languageCode}
                        >
                          {entry.displayName}
                        </option>
                      )}
                    </For>
                  </select>
                </Show>
              </div>
              <Show when={!props.saved}>
                <p
                  id="draft-languageCode-message"
                  class={props.errors.languageCode ? styles.fieldError : styles.hint}
                >
                  {props.errors.languageCode ??
                    (props.languageError
                      ? "Item languages are unavailable."
                      : props.languages === undefined
                        ? "Loading item languages…"
                        : props.languages.length === 0
                          ? "No enabled item languages."
                          : "")}
                </p>
                <Show when={props.languageError}>
                  <button
                    type="button"
                    class={`ui-button ${styles.fieldAction}`}
                    onClick={() => props.retryLanguages()}
                  >
                    Retry languages
                  </button>
                </Show>
              </Show>
            </div>
            <DraftText
              name="title"
              label="Title"
              placeholder="Enter article title…"
              requiredToPublish={!props.revisionHref}
              value={props.values.title}
              error={props.errors.title}
              update={(value) => props.update("title", value)}
            />
            <DraftText
              name="sourceText"
              label="Source text"
              rows={9}
              placeholder="Paste or write your article here…"
              requiredToPublish={!props.revisionHref}
              lang={props.values.languageCode}
              value={props.values.sourceText}
              error={props.errors.sourceText}
              readOnly={props.revisionHref !== undefined}
              update={(value) => props.update("sourceText", value)}
            />
          </section>
          <Show when={props.revisionHref} fallback={props.audio}>
            {(href) => (
              <section class={styles.paper} aria-label="Published recording">
                <h2 class={styles.panelTitle}>
                  <Volume2 size={17} aria-hidden="true" /> Published recording
                </h2>
                <div class={styles.speechFields}>
                  <div class="ui-field ui-field--spaced">
                    <label class="ui-label ui-label--strong" for="draft-voiceId">
                      Voice
                    </label>
                    <input
                      class="ui-input ui-input--roomy"
                      id="draft-voiceId"
                      value={props.values.voiceId ?? "Unavailable"}
                      readonly
                    />
                  </div>
                  <div class="ui-field ui-field--spaced">
                    <label class="ui-label ui-label--strong" for="draft-speakingRate">
                      Speaking rate
                    </label>
                    <input
                      class="ui-input ui-input--roomy"
                      id="draft-speakingRate"
                      value={
                        props.values.speakingRate ? `${props.values.speakingRate}×` : "Unavailable"
                      }
                      readonly
                    />
                  </div>
                </div>
                <a
                  class={["ui-button", styles.fieldAction]}
                  href={href()}
                  state={JSON.stringify(location.state)}
                >
                  Edit Text &amp; Voice
                </a>
              </section>
            )}
          </Show>
        </div>
        <section class={styles.details} aria-labelledby="draft-details">
          <div class={styles.panelHeader}>
            <h2 class={styles.panelTitle} id="draft-details">
              <FileCog size={17} aria-hidden="true" />
              Article details
            </h2>
            <span class={["ui-badge", styles.stateBadge]} data-tone="neutral">
              Optional
            </span>
          </div>
          {props.cover}
          <div class={styles.detailGroup}>
            <TopicPicker
              topics={props.topics}
              selected={props.values.topicIds}
              change={(ids) => props.update("topicIds", ids)}
            />
          </div>
          <div class="ui-field ui-field--spaced">
            <label class="ui-label ui-label--strong" for="draft-difficulty">
              Difficulty
            </label>
            <select
              class="ui-select ui-select--full ui-input--roomy"
              id="draft-difficulty"
              data-difficulty={props.values.difficulty}
              value={props.values.difficulty}
              onChange={(event) =>
                props.update("difficulty", event.currentTarget.value as DraftFields["difficulty"])
              }
            >
              <For each={difficulties}>
                {(entry) => (
                  <option value={entry.value} selected={entry.value === props.values.difficulty}>
                    {entry.label}
                  </option>
                )}
              </For>
            </select>
          </div>
          <DraftText
            name="description"
            label="Description"
            rows={3}
            placeholder="Write a short summary of the article…"
            value={props.values.description}
            error={props.errors.description}
            update={(value) => props.update("description", value)}
          />
          <details class={styles.privateNotes} ref={privateNotes}>
            <summary>
              <span>
                <NotebookPen size={16} aria-hidden="true" /> Private notes
              </span>
              <span class={styles.notesMeta}>
                {props.values.notes ? "Notes added" : "Optional"}
                <ChevronDown size={15} aria-hidden="true" />
              </span>
            </summary>
            <DraftText
              name="notes"
              label="Notes"
              placeholder="Add personal notes about this article…"
              rows={4}
              value={props.values.notes}
              error={props.errors.notes}
              update={(value) => props.update("notes", value)}
            />
          </details>
        </section>
      </div>
    </fieldset>
  );
}

function DraftText(props: {
  name: TextField;
  label: string;
  rows?: number;
  placeholder?: string;
  requiredToPublish?: boolean;
  lang?: string;
  value: string;
  error?: string;
  readOnly?: boolean;
  update: (value: string) => void;
}) {
  const id = () => `draft-${props.name}`;
  const isSource = () => props.name === "sourceText";
  const countId = () => `${id()}-count`;
  const errorId = () => `${id()}-error`;
  const descriptions = () =>
    [
      isSource() && !props.readOnly ? `${id()}-help` : undefined,
      props.readOnly ? undefined : countId(),
      props.error ? errorId() : undefined,
    ]
      .filter(Boolean)
      .join(" ") || undefined;
  const count = createMemo(() => textLength(props.name, props.value));
  const formatCount = (value: number) => value.toLocaleString("en-US");
  const counter = () => (
    <span
      id={countId()}
      class={count() > textLimits[props.name] ? styles.fieldError : styles.count}
      title={isSource() ? "Source text length is measured in UTF-16 code units." : undefined}
    >
      {formatCount(count())} / {formatCount(textLimits[props.name])}
    </span>
  );
  let paste: string | undefined;

  function rememberPaste(event: ClipboardEvent & { currentTarget: HTMLTextAreaElement }) {
    const inserted = event.clipboardData?.getData("text/plain");
    paste = inserted
      ? replaceTextareaRange(
          props.value,
          event.currentTarget.selectionStart,
          event.currentTarget.selectionEnd,
          inserted,
        )
      : undefined;
  }

  function editTextarea(event: InputEvent & { currentTarget: HTMLTextAreaElement }) {
    const next = event.currentTarget.value;
    props.update(
      event.inputType === "insertFromPaste" && paste !== undefined && displayedText(paste) === next
        ? paste
        : applyTextareaEdit(props.value, next),
    );
    paste = undefined;
  }

  return (
    <div class="ui-field ui-field--spaced">
      <div class={styles.fieldHead}>
        <span>
          <label class="ui-label ui-label--strong" for={id()}>
            {props.label}
          </label>
          <Show when={props.requiredToPublish}>
            <span aria-hidden="true" class={styles.required}>
              {" "}
              *
            </span>
          </Show>
        </span>
        <Show when={!props.readOnly && !isSource()}>{counter()}</Show>
      </div>
      <Show
        when={props.rows}
        fallback={
          <input
            class="ui-input ui-input--roomy"
            id={id()}
            type="text"
            placeholder={props.placeholder}
            value={props.value}
            aria-invalid={props.error ? "true" : undefined}
            aria-describedby={descriptions()}
            onInput={(event) => props.update(event.currentTarget.value)}
          />
        }
      >
        <textarea
          id={id()}
          class={[
            "ui-input ui-input--roomy",
            {
              [styles.source]: isSource(),
              [styles.descriptionInput]: props.name === "description",
            },
          ]}
          rows={props.rows}
          placeholder={props.placeholder}
          lang={props.lang || undefined}
          readonly={props.readOnly}
          spellcheck={isSource() ? "false" : "true"}
          value={displayedText(props.value)}
          aria-invalid={props.error ? "true" : undefined}
          aria-describedby={descriptions()}
          onPaste={rememberPaste}
          onInput={editTextarea}
        />
      </Show>
      <Show when={isSource() && !props.readOnly}>
        <div class={styles.fieldHead}>
          <p id={`${id()}-help`} class={styles.hint}>
            Original text in your learning language.
          </p>
          {counter()}
        </div>
      </Show>
      <Show when={props.error}>
        <p class={styles.fieldError} id={errorId()}>
          {props.error}
        </p>
      </Show>
    </div>
  );
}
