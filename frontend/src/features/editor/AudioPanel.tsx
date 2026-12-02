import { AudioLines, LoaderCircle, RefreshCw, Volume2 } from "@lucide/solid";
import { For, Show } from "solid-js";
import AudioPlayer from "../../components/AudioPlayer";
import type { SpeechRate } from "../../preferences/storage";
import styles from "./DraftEditor.module.css";
import { audioStatusLabel, type useDraftAudio } from "./useDraftAudio";

export default function AudioPanel(props: {
  audio: ReturnType<typeof useDraftAudio>;
  saved: boolean;
  changed: boolean;
  disabled: boolean;
}) {
  const selectedVoice = () => props.audio.selection()?.voice.voiceId ?? "";
  const selectedRate = () => props.audio.selection()?.rate;
  const unavailableVoice = () => props.audio.voices()?.length && !selectedVoice();
  const status = () => props.audio.status();
  const working = () => props.audio.submitting() || props.audio.active();
  const tone = () => {
    switch (status()) {
      case "READY":
        return "success";
      case "FAILED":
        return "danger";
      case "OUTDATED":
      case "EXPIRED":
        return "warning";
      default:
        return "neutral";
    }
  };
  const regenerate = () => status() === "READY" || status() === "OUTDATED";
  const generationLabel = () => {
    if (regenerate()) return "Regenerate Audio";
    if (status() === "FAILED") return "Retry Audio";
    if (status() === "EXPIRED") return "Generate New Preview";
    return props.saved ? "Generate Audio" : "Generate Preview";
  };

  return (
    <section class={[styles.paper, styles.audio]} aria-labelledby="draft-audio">
      <div class={styles.panelHeader}>
        <h2 class={styles.panelTitle} id="draft-audio">
          <span class={styles.audioIcon}>
            <Volume2 size={18} aria-hidden="true" />
          </span>{" "}
          Audio
        </h2>
        <p role="status" class={["ui-badge", styles.stateBadge]} data-tone={tone()}>
          <Show when={working()}>
            <LoaderCircle class={styles.spinner} size={13} aria-hidden="true" />
          </Show>
          {props.audio.submitting() ? "Submitting…" : audioStatusLabel[status()]}
        </p>
      </div>
      <div class={styles.speechFields}>
        <div class="ui-field ui-field--spaced">
          <label class="ui-label ui-label--strong" for="draft-voiceId">
            Voice
          </label>
          <select
            class="ui-select ui-select--full ui-input--roomy"
            id="draft-voiceId"
            value={selectedVoice()}
            disabled={props.disabled || !props.audio.voices()?.length}
            onChange={(event) =>
              props.audio.changeSpeech(event.currentTarget.value, selectedRate() ?? 1)
            }
          >
            <Show when={!selectedVoice()}>
              <option value="">Choose a voice</option>
            </Show>
            <For each={props.audio.voices()}>
              {(voice) => (
                <option value={voice.voiceId} selected={voice.voiceId === selectedVoice()}>
                  {voice.displayName}
                </option>
              )}
            </For>
          </select>
        </div>
        <div class="ui-field ui-field--spaced">
          <label class="ui-label ui-label--strong" for="draft-speakingRate">
            Speaking rate
          </label>
          <select
            class="ui-select ui-select--full ui-input--roomy"
            id="draft-speakingRate"
            value={String(selectedRate() ?? 1)}
            disabled={props.disabled || selectedRate() === undefined}
            onChange={(event) =>
              props.audio.changeSpeech(
                selectedVoice(),
                Number(event.currentTarget.value) as SpeechRate,
              )
            }
          >
            <For each={props.audio.selection()?.rates ?? [1]}>
              {(rate) => (
                <option value={String(rate)} selected={rate === selectedRate()}>
                  {rate}×
                </option>
              )}
            </For>
          </select>
        </div>
      </div>
      <Show when={props.audio.voiceError()}>
        <div class={styles.audioMessage}>
          <p role="status">{props.audio.voiceError()}</p>
          <button type="button" class="ui-button" onClick={() => props.audio.retryVoices()}>
            Retry voices
          </button>
        </div>
      </Show>
      <Show when={props.audio.voices()?.length === 0}>
        <p class={styles.hint}>No voices are available for this language.</p>
      </Show>
      <Show when={unavailableVoice()}>
        <p class={styles.hint}>Choose an available voice to replace the saved voice.</p>
      </Show>
      <Show when={props.audio.media()?.src} keyed>
        {(src) => <AudioPlayer src={src} download={props.audio.media()!.download} />}
      </Show>
      <div class={styles.audioActions}>
        <button
          type="button"
          class={["ui-button", styles.audioGenerate]}
          disabled={!props.audio.canGenerate()}
          onClick={() => props.audio.generate()}
        >
          <Show when={regenerate()} fallback={<AudioLines size={16} aria-hidden="true" />}>
            <RefreshCw size={16} aria-hidden="true" />
          </Show>
          {generationLabel()}
        </button>
        <Show when={status() === "READY"}>
          <p class={styles.hint}>Audio matches current source text.</p>
        </Show>
        <Show when={status() === "NOT_GENERATED" && props.audio.inputs()?.sourceText.trim() === ""}>
          <p class={styles.hint}>Enter source text to generate audio.</p>
        </Show>
        <Show when={!props.saved && status() === "OUTDATED"}>
          <p class={styles.hint}>Regenerate the preview to match your changes.</p>
        </Show>
      </div>
      <Show when={!props.saved}>
        <p class={styles.hint}>Temporary previews expire after 24 hours.</p>
      </Show>
      <Show when={props.saved && props.changed}>
        <p class={styles.hint}>Save your text, voice, or rate changes before generating audio.</p>
      </Show>
      <Show when={props.audio.errorCode() === "GENERATION_INTERRUPTED"}>
        <p role="status">
          The backend restarted during generation. You can start a new generation when ready.
        </p>
      </Show>
      <Show
        when={
          props.audio.status() === "FAILED" && props.audio.errorCode() !== "GENERATION_INTERRUPTED"
        }
      >
        <p class={styles.hint}>Audio generation failed. Check the speech provider and try again.</p>
      </Show>
      <Show when={props.audio.actionError()}>
        <p role="alert" class={styles.fieldError}>
          {props.audio.actionError()}
        </p>
      </Show>
      <Show when={props.audio.needsRecovery() && !props.audio.submitting()}>
        <button
          type="button"
          class={`ui-button ${styles.fieldAction}`}
          disabled={props.disabled}
          onClick={() => props.audio.recover()}
        >
          Recover generation
        </button>
      </Show>
      <Show when={props.audio.pollError()}>
        <div class={styles.audioMessage}>
          <p role="status">{props.audio.pollError()}</p>
          <button type="button" class="ui-button" onClick={() => props.audio.checkStatus()}>
            Check audio status
          </button>
        </div>
      </Show>
    </section>
  );
}
