import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onSettled,
  useContext,
  type Accessor,
  type ParentProps,
} from "solid-js";
import { apiGet, type LearningLanguage } from "../api/client";
import { refreshRequest, requestSignal } from "../api/reactive";
import {
  darkMedia,
  normalizeToolbar,
  readPreference,
  readReaderPreferences,
  readSpeechPreference,
  savePreference,
  saveReaderPreferences,
  saveSpeechPreference,
  type Language,
  type LibraryView,
  type PlaybackSpeed,
  type ReaderPreferences,
  type ReaderPatch,
  type SpeechPreference,
  type Theme,
} from "./storage";

interface LocalPreferences {
  theme: Accessor<Theme>;
  resolvedTheme: Accessor<Exclude<Theme, "system">>;
  changeTheme: (value: Theme) => void;
  libraryView: Accessor<LibraryView>;
  changeLibraryView: (value: LibraryView) => void;
  language: Accessor<Language>;
  changeLanguage: (value: Language) => void;
  languages: Accessor<LearningLanguage[] | undefined>;
  languageError: Accessor<boolean>;
  retryLanguages: () => void;
  playbackSpeed: Accessor<PlaybackSpeed>;
  changePlaybackSpeed: (speed: PlaybackSpeed) => void;
  speech: (language: Language) => SpeechPreference | undefined;
  changeSpeech: (language: Language, value: SpeechPreference) => void;
  reader: Accessor<ReaderPreferences>;
  changeReader: (patch: ReaderPatch) => void;
  readerSessionOnly: Accessor<boolean>;
}

const Preferences = createContext<LocalPreferences>();

export function PreferenceProvider(props: ParentProps) {
  const [theme, setTheme] = createSignal(readPreference("theme"));
  const [systemDark, setSystemDark] = createSignal(
    typeof window !== "undefined" && (window.matchMedia?.(darkMedia).matches ?? false),
  );
  const resolvedTheme = createMemo(() =>
    theme() === "dark" || (theme() === "system" && systemDark()) ? "dark" : "light",
  );
  const [libraryView, setLibraryView] = createSignal(readPreference("libraryView"));
  const [preferredLanguage, setPreferredLanguage] = createSignal(readPreference("language"));
  const [playbackSpeed, setPlaybackSpeed] = createSignal(readPreference("playbackSpeed"));
  const [reader, setReader] = createSignal(readReaderPreferences());
  const [readerSessionOnly, setReaderSessionOnly] = createSignal(false);
  const [speech, setSpeech] = createSignal({
    "zh-CN": readSpeechPreference("zh-CN"),
    "ko-KR": readSpeechPreference("ko-KR"),
  });
  const catalog = createMemo(
    () =>
      apiGet("/languages", requestSignal()).then(
        ({ items }) => items,
        () => null,
      ),
    { loadingValue: undefined, ssrSource: "client" },
  );
  const languages = () => catalog() ?? undefined;
  const language = createMemo(() => {
    const preferred = preferredLanguage();
    const available = languages();
    return (
      available?.find((entry) => entry.code === preferred)?.code ??
      available?.[0]?.code ??
      preferred
    );
  });

  createEffect(resolvedTheme, (mode) => {
    document.documentElement.dataset.theme = mode;
  });
  onSettled(() => {
    const media = window.matchMedia?.(darkMedia);
    if (!media) return;
    const onSystemChange = () => setSystemDark(media.matches);
    onSystemChange();
    media.addEventListener("change", onSystemChange);
    return () => {
      media.removeEventListener("change", onSystemChange);
    };
  });

  const value: LocalPreferences = {
    theme,
    resolvedTheme,
    changeTheme(mode) {
      setTheme(mode);
      savePreference("theme", mode);
    },
    libraryView,
    changeLibraryView(view) {
      setLibraryView(view);
      savePreference("libraryView", view);
    },
    language,
    changeLanguage(code) {
      setPreferredLanguage(code);
      savePreference("language", code);
    },
    languages,
    languageError: () => catalog() === null,
    retryLanguages: () => refreshRequest(catalog),
    playbackSpeed,
    changePlaybackSpeed(speed) {
      setPlaybackSpeed(speed);
      savePreference("playbackSpeed", speed);
    },
    speech: (code) => speech()[code],
    changeSpeech(code, value) {
      setSpeech((previous) => ({ ...previous, [code]: value }));
      saveSpeechPreference(code, value);
    },
    reader,
    readerSessionOnly,
    changeReader(patch) {
      let changed = false;
      setReader((previous) => {
        const toolbar = patch.toolbar
          ? normalizeToolbar({ ...previous.toolbar, ...patch.toolbar })
          : previous.toolbar;
        const next = { ...previous, ...patch, toolbar };
        changed =
          next.vocabularyDisplay !== previous.vocabularyDisplay ||
          next.showVocabularyDetails !== previous.showVocabularyDetails ||
          (Object.keys(toolbar) as (keyof typeof toolbar)[]).some(
            (key) => toolbar[key] !== previous.toolbar[key],
          );
        return changed ? next : previous;
      });
      if (changed && !saveReaderPreferences(patch)) setReaderSessionOnly(true);
    },
  };
  return <Preferences value={value}>{props.children}</Preferences>;
}

export function usePreferences() {
  return useContext(Preferences);
}
