import { fireEvent, render } from "@solidjs/testing-library";
import { createEffect, createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { PreferenceProvider, usePreferences } from "./Preferences";
import {
  defaultTypography,
  readPreference,
  readReaderPreferences,
  readSpeechPreference,
  saveReaderPreferences,
} from "./storage";

const key = "taotale.preferences.reader";
const defaults = { version: 1, ...defaultTypography, showVocabulary: true };

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

it("recovers from invalid stored values", () => {
  localStorage.setItem("taotale.preferences.theme", "invalid");
  localStorage.setItem("taotale.preferences.language", "ja-JP");
  expect(readPreference("theme")).toBe("system");
  expect(readPreference("language")).toBe("zh-CN");
  localStorage.setItem("taotale.preferences.playbackSpeed", "Infinity");
  localStorage.setItem(
    "taotale.preferences.reader",
    '{"vocabularyDisplay":"unknown","showVocabularyDetails":"true"}',
  );
  localStorage.setItem("taotale.preferences.speech.zh-CN", "{");
  localStorage.setItem(
    "taotale.preferences.speech.ko-KR",
    '{"voiceId":"unknown","speakingRate":7}',
  );
  expect(readPreference("playbackSpeed")).toBe("1");
  expect(readReaderPreferences()).toEqual({
    toolbar: defaults,
    vocabularyDisplay: "both",
    showVocabularyDetails: false,
  });
  expect(readSpeechPreference("zh-CN")).toBeUndefined();
  expect(readSpeechPreference("ko-KR")).toBeUndefined();
  localStorage.setItem("taotale.preferences.reader", '{"vocabularyDisplay":"acquired"}');
  expect(readReaderPreferences()).toEqual({
    toolbar: defaults,
    vocabularyDisplay: "acquired",
    showVocabularyDetails: false,
  });
});

it.each(["{", "[]", "null", '{"toolbar":[]}', '{"toolbar":{"fontSize":32}}'])(
  "leaves %s untouched until an edit",
  (raw) => {
    localStorage.setItem(key, raw);
    expect(readReaderPreferences().toolbar).toEqual(defaults);
    expect(localStorage.getItem(key)).toBe(raw);
    expect(saveReaderPreferences({ toolbar: { fontSize: 18 } })).toBe(true);
    expect(readReaderPreferences().toolbar).toEqual({ ...defaults, fontSize: 18 });
  },
);

it("validates V1 fields independently and preserves extensions and newer sibling edits on reset", () => {
  const toolbar = {
    version: 1,
    fontSize: 23,
    fontWeight: "700",
    fontFamily: "sans",
    lineHeight: 2,
    showVocabulary: false,
    extra: 3,
  };
  localStorage.setItem(key, JSON.stringify({ toolbar }));
  expect(readReaderPreferences().toolbar).toEqual({
    ...defaults,
    fontFamily: "sans",
    showVocabulary: false,
  });
  localStorage.setItem(
    key,
    JSON.stringify({ toolbar, vocabularyDisplay: "acquired", custom: true }),
  );
  saveReaderPreferences({ toolbar: { fontSize: 36, fontWeight: 700, lineHeight: 2.1 } });
  saveReaderPreferences({ showVocabularyDetails: true });
  expect(readReaderPreferences().toolbar).toMatchObject({
    fontSize: 36,
    fontWeight: 700,
    lineHeight: 2.1,
    showVocabulary: false,
  });
  saveReaderPreferences({ toolbar: defaultTypography });
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({
    custom: true,
    vocabularyDisplay: "acquired",
    showVocabularyDetails: true,
    toolbar: { ...defaults, showVocabulary: false, extra: 3 },
  });
});

it("does not downgrade future toolbar records", () => {
  const raw = '{"toolbar":{"version":2,"fontSize":30},"vocabularyDisplay":"learning"}';
  localStorage.setItem(key, raw);
  expect(readReaderPreferences().toolbar).toEqual(defaults);
  expect(saveReaderPreferences({ toolbar: { showVocabulary: false } })).toBe(false);
  expect(localStorage.getItem(key)).toBe(raw);
});

it("keeps preferences usable in memory when browser storage is blocked", () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const denied = () => {
    throw new DOMException("Storage blocked", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied);
  expect(readPreference("playbackSpeed")).toBe("1");
  expect(readReaderPreferences().showVocabularyDetails).toBe(false);
  expect(readSpeechPreference("ko-KR")).toBeUndefined();
  function Settings() {
    const preferences = usePreferences();
    return (
      <button
        type="button"
        onClick={() => {
          preferences.changePlaybackSpeed("1.5");
          preferences.changeReader({ showVocabularyDetails: true });
          preferences.changeReader({ vocabularyDisplay: "learning" });
          preferences.changeSpeech("ko-KR", { voiceId: "ko-KR-mock", speakingRate: 1.25 });
        }}
      >
        {preferences.playbackSpeed()} {String(preferences.reader.showVocabularyDetails)}{" "}
        {preferences.reader.vocabularyDisplay} {preferences.speech("ko-KR")?.speakingRate}
      </button>
    );
  }
  const view = render(() => (
    <PreferenceProvider>
      <Settings />
    </PreferenceProvider>
  ));
  fireEvent.click(view.getByRole("button"));
  flush();
  expect(view.getByRole("button")).toHaveTextContent("1.5 true learning 1.25");
});

it("isolates toolbar and language edits and merges same-turn preference changes", () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const unrelated = vi.fn();
  function Settings() {
    const preferences = usePreferences();
    createEffect(
      () => {
        unrelated();
        return [preferences.reader.toolbar.showVocabulary, preferences.speech("ko-KR")];
      },
      () => {},
    );
    return (
      <button
        type="button"
        onClick={() => {
          preferences.changeReader({ toolbar: { fontSize: 28 } });
          preferences.changeReader({ toolbar: { fontWeight: 700 } });
          preferences.changeSpeech("zh-CN", { voiceId: "zh", speakingRate: 1.25 });
        }}
      >
        {preferences.reader.toolbar.fontSize} {preferences.reader.toolbar.fontWeight}{" "}
        {preferences.speech("zh-CN")?.voiceId}
      </button>
    );
  }
  const view = render(() => (
    <PreferenceProvider>
      <Settings />
    </PreferenceProvider>
  ));
  flush();
  expect(unrelated).toHaveBeenCalledTimes(1);
  fireEvent.click(view.getByRole("button"));
  flush();
  expect(view.getByRole("button")).toHaveTextContent("28 700 zh");
  expect(readReaderPreferences().toolbar).toMatchObject({ fontSize: 28, fontWeight: 700 });
  expect(unrelated).toHaveBeenCalledTimes(1);
});

it("applies and saves a theme without remounting a stateful child", () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  let mounts = 0;
  function Stateful() {
    mounts++;
    const preferences = usePreferences();
    const [count, setCount] = createSignal(0);
    return (
      <>
        <button type="button" onClick={() => setCount((value) => value + 1)}>
          Count {count()}
        </button>
        <button type="button" onClick={() => preferences.changeTheme("dark")}>
          Use dark
        </button>
      </>
    );
  }
  const view = render(() => (
    <PreferenceProvider>
      <Stateful />
    </PreferenceProvider>
  ));
  const counter = view.getByRole("button", { name: "Count 0" });
  fireEvent.click(counter);
  flush();
  fireEvent.click(view.getByRole("button", { name: "Use dark" }));
  flush();
  expect(view.getByRole("button", { name: "Count 1" })).toBe(counter);
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("taotale.preferences.theme")).toBe("dark");
  expect(mounts).toBe(1);
});
