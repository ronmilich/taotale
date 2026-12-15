import { Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from "@lucide/solid";
import { For, Show, createSignal, onSettled } from "solid-js";
import { usePreferences } from "../../preferences/Preferences";
import { playbackSpeeds, validatePreference } from "../../preferences/storage";
import { bindPlayback, formatTime, type Transcript } from "./playback";
import styles from "./ReaderArticle.module.css";

export type Recording = {
  assetId: string;
  src: string;
  download: string;
  resumeKey: string;
  transcript: Transcript;
};
export type Seek = (ms: number) => void;

export default function ReaderPlayer(props: {
  recording: Recording;
  onSegment(index: number): void;
  onAdvanced(): void;
  onEnded(): void;
  onSeekable(seek?: Seek): void;
  onError(): void;
}) {
  let audio!: HTMLAudioElement;
  let binding: ReturnType<typeof bindPlayback> | undefined;
  const [ready, setReady] = createSignal(false);
  const [playing, setPlaying] = createSignal(false);
  const [buffering, setBuffering] = createSignal(false);
  const [position, setPosition] = createSignal(0);
  const [muted, setMuted] = createSignal(false);
  const preferences = usePreferences();
  const speed = preferences.playbackSpeed;
  const duration = () => props.recording.transcript.durationMs;
  const seek = (ms: number) => binding?.seek(ms);

  onSettled(() => {
    audio.defaultPlaybackRate = audio.playbackRate = Number(speed());
    binding = bindPlayback(audio, props.recording.transcript, props.recording.resumeKey, {
      position: setPosition,
      segment: props.onSegment,
      advanced: props.onAdvanced,
      ended: props.onEnded,
      playing: setPlaying,
      buffering: setBuffering,
      ready() {
        setReady(true);
        props.onSeekable(seek);
      },
      failed: props.onError,
    });
    return () => {
      binding?.dispose();
      binding = undefined;
      props.onSeekable();
      props.onSegment(-1);
    };
  });

  async function toggle() {
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (audio.ended) seek(0);
    try {
      await audio.play();
    } catch (error) {
      if (binding && !(error instanceof DOMException && error.name === "AbortError"))
        props.onError();
    }
  }
  return (
    <div class={styles.transport}>
      <audio
        ref={audio}
        preload="metadata"
        aria-label="Article recording"
        src={props.recording.src}
      />
      <button
        type="button"
        class={["ui-button ui-button--quiet ui-button--toggle ui-button--icon", styles.icon]}
        aria-label="Back 5 seconds"
        title="Back 5 seconds"
        disabled={!ready()}
        onClick={() => seek(audio.currentTime * 1000 - 5000)}
      >
        <RotateCcw size={18} aria-hidden="true" />
        <small aria-hidden="true">5s</small>
      </button>
      <button
        type="button"
        class={["ui-button ui-button--primary", styles.play]}
        aria-label={playing() ? "Pause" : "Play"}
        title={playing() ? "Pause" : "Play"}
        disabled={!ready()}
        onClick={() => void toggle()}
      >
        <Show when={playing()} fallback={<Play size={19} fill="currentColor" aria-hidden="true" />}>
          <Pause size={19} fill="currentColor" aria-hidden="true" />
        </Show>
      </button>
      <button
        type="button"
        class={["ui-button ui-button--quiet ui-button--toggle ui-button--icon", styles.icon]}
        aria-label="Forward 5 seconds"
        title="Forward 5 seconds"
        disabled={!ready()}
        onClick={() => seek(audio.currentTime * 1000 + 5000)}
      >
        <RotateCw size={18} aria-hidden="true" />
        <small aria-hidden="true">5s</small>
      </button>
      <div class={styles.seekBar}>
        <span class={styles.time}>{formatTime(position())}</span>
        <input
          type="range"
          aria-label="Playback position"
          aria-valuetext={formatTime(position())}
          min="0"
          max={duration()}
          step="any"
          value={position()}
          style={{ "--timeline-progress": `${(position() / duration()) * 100}%` }}
          disabled={!ready()}
          onInput={(event) => seek(event.currentTarget.valueAsNumber)}
        />
        <span class={styles.time}>{formatTime(duration())}</span>
      </div>
      <select
        class="ui-select"
        aria-label="Playback speed"
        value={speed()}
        onChange={(event) => {
          const value = validatePreference("playbackSpeed", event.currentTarget.value);
          audio.playbackRate = Number(value);
          preferences.changePlaybackSpeed(value);
        }}
      >
        <For each={playbackSpeeds}>
          {(rate) => (
            <option value={rate} selected={speed() === rate}>
              {rate}×
            </option>
          )}
        </For>
      </select>
      <button
        type="button"
        class={["ui-button ui-button--quiet ui-button--toggle ui-button--icon", styles.icon]}
        aria-label={muted() ? "Unmute" : "Mute"}
        title={muted() ? "Unmute" : "Mute"}
        onClick={() => {
          audio.muted = !audio.muted;
          setMuted(audio.muted);
        }}
      >
        <Show when={muted()} fallback={<Volume2 size={19} aria-hidden="true" />}>
          <VolumeX size={19} aria-hidden="true" />
        </Show>
      </button>
      <Show when={buffering()}>
        <span class={styles.buffering} role="status">
          Buffering…
        </span>
      </Show>
    </div>
  );
}
