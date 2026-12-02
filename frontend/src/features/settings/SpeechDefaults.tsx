import { Errored, For, Loading, Show, createMemo } from "solid-js";
import { listVoices, type LearningLanguage } from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import { usePreferences } from "../../preferences/Preferences";
import { speechRates, type SpeechRate } from "../../preferences/storage";
import styles from "./Settings.module.css";

export default function SpeechDefaults(props: { language: LearningLanguage }) {
  const preferences = usePreferences();
  const voices = createMemo(
    async () => {
      const code = props.language.code;
      const { items } = await listVoices(code, requestSignal(10_000));
      return items.filter((voice) => voice.languageCode === code);
    },
    { ssrSource: "client" },
  );
  const selection = createMemo(() => {
    const saved = preferences.speech(props.language.code);
    const catalog = voices();
    const voice = catalog?.find((entry) => entry.voiceId === saved?.voiceId) ?? catalog?.[0];
    const rates = speechRates.filter((rate) => voice?.speakingRates.includes(rate));
    const rate =
      saved && rates.includes(saved.speakingRate)
        ? saved.speakingRate
        : rates.includes(1)
          ? 1
          : rates[0];
    return { voice, rates, rate };
  });
  function chooseVoice(id: string) {
    const voice = voices()?.find((entry) => entry.voiceId === id);
    if (!voice) return;
    const current = selection().rate;
    const rates = speechRates.filter((rate) => voice.speakingRates.includes(rate));
    const speakingRate =
      current !== undefined && rates.includes(current) ? current : rates.includes(1) ? 1 : rates[0];
    if (speakingRate !== undefined)
      preferences.changeSpeech(props.language.code, { voiceId: id, speakingRate });
  }

  return (
    <fieldset class={["ui-fieldset ui-fieldset--outlined", styles.speech]}>
      <legend class="ui-label">{props.language.displayName}</legend>
      <Errored
        fallback={
          <>
            <p role="alert">Speech voices are unavailable.</p>
            <button type="button" class="ui-button" onClick={() => refreshRequest(voices)}>
              Retry voices
            </button>
          </>
        }
      >
        <Loading fallback={<p role="status">Loading voices…</p>}>
          <Show when={voices().length} fallback={<p role="status">No voices available.</p>}>
            <div class={styles.fields}>
              <label class="ui-field ui-label">
                Default voice
                <select
                  class="ui-select"
                  value={selection().voice?.voiceId ?? ""}
                  onChange={(event) => chooseVoice(event.currentTarget.value)}
                >
                  <For each={voices()}>
                    {(voice) => (
                      <option
                        value={voice.voiceId}
                        selected={selection().voice?.voiceId === voice.voiceId}
                      >
                        {voice.displayName}
                      </option>
                    )}
                  </For>
                </select>
              </label>
              <label class="ui-field ui-label">
                Default speaking rate
                <select
                  class="ui-select"
                  value={String(selection().rate ?? "")}
                  onChange={(event) => {
                    const { voice, rates } = selection();
                    const rate = Number(event.currentTarget.value) as SpeechRate;
                    if (voice && rates.includes(rate))
                      preferences.changeSpeech(props.language.code, {
                        voiceId: voice.voiceId,
                        speakingRate: rate,
                      });
                  }}
                >
                  <For each={selection().rates}>
                    {(rate) => (
                      <option value={rate} selected={selection().rate === rate}>
                        {rate}×
                      </option>
                    )}
                  </For>
                </select>
              </label>
            </div>
          </Show>
        </Loading>
      </Errored>
    </fieldset>
  );
}
