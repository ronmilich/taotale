import type { LearningLanguage } from "../api/client";

export type Language = LearningLanguage["code"];
export const speechRates = [0.75, 1, 1.25] as const;
export type SpeechRate = (typeof speechRates)[number];
export type SpeechPreference = { voiceId: string; speakingRate: SpeechRate };
export const themes = ["system", "light", "dark"] as const;
export type Theme = (typeof themes)[number];
export type LibraryView = "grid" | "list";
export const playbackSpeeds = ["0.75", "1", "1.25", "1.5"] as const;
export type PlaybackSpeed = (typeof playbackSpeeds)[number];
export const vocabularyDisplays = ["both", "learning", "acquired"] as const;
export type VocabularyDisplay = (typeof vocabularyDisplays)[number];
export const readerSizes = [16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36] as const;
export const readerFaces = ["serif", "sans"] as const;
export const readerWeights = [400, 700] as const;
export const readerSpacing = [1.5, 1.8, 2.1] as const;
export const defaultTypography = {
  fontSize: 22,
  fontFamily: "serif",
  fontWeight: 400,
  lineHeight: 1.8,
} as const;

export type ReaderToolbarPreferences = {
  version: 1;
  fontSize: (typeof readerSizes)[number];
  fontFamily: (typeof readerFaces)[number];
  fontWeight: (typeof readerWeights)[number];
  lineHeight: (typeof readerSpacing)[number];
  showVocabulary: boolean;
};
export type ToolbarPatch = Partial<Omit<ReaderToolbarPreferences, "version">>;
export type ReaderPreferences = {
  vocabularyDisplay: VocabularyDisplay;
  showVocabularyDetails: boolean;
  toolbar: ReaderToolbarPreferences;
};
export type ReaderPatch = Partial<Omit<ReaderPreferences, "toolbar">> & { toolbar?: ToolbarPatch };
type Preferences = {
  theme: Theme;
  language: Language;
  playbackSpeed: (typeof playbackSpeeds)[number];
  libraryView: LibraryView;
};

const prefix = "taotale.preferences.";
const defaults: Preferences = {
  theme: "system",
  language: "zh-CN",
  playbackSpeed: "1",
  libraryView: "grid",
};
const choices: { [K in keyof Preferences]: ReadonlyArray<Preferences[K]> } = {
  theme: themes,
  language: ["zh-CN", "ko-KR"],
  playbackSpeed: playbackSpeeds,
  libraryView: ["grid", "list"],
};

export function validatePreference<K extends keyof Preferences>(
  key: K,
  value: string | null,
): Preferences[K] {
  return choices[key].find((choice) => choice === value) ?? defaults[key];
}

export function readPreference<K extends keyof Preferences>(key: K): Preferences[K] {
  try {
    return validatePreference(key, window.localStorage.getItem(prefix + key));
  } catch {
    return defaults[key];
  }
}

export function savePreference<K extends keyof Preferences>(key: K, value: Preferences[K]) {
  try {
    window.localStorage.setItem(prefix + key, value);
  } catch {
    // The in-memory setting still works when storage is unavailable.
  }
}

export function readSpeechPreference(language: Language): SpeechPreference | undefined {
  try {
    const value = JSON.parse(window.localStorage.getItem(prefix + "speech." + language) ?? "null");
    if (value && typeof value.voiceId === "string" && speechRates.includes(value.speakingRate)) {
      return { voiceId: value.voiceId, speakingRate: value.speakingRate };
    }
  } catch {
    // A malformed or inaccessible preference falls back to the voice catalog.
  }
}

export function saveSpeechPreference(language: Language, value: SpeechPreference) {
  try {
    window.localStorage.setItem(prefix + "speech." + language, JSON.stringify(value));
  } catch {
    // The draft still has the selected values.
  }
}

const readerKey = prefix + "reader";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readerRecord() {
  const raw = window.localStorage.getItem(readerKey);
  try {
    return raw ? record(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function normalizeToolbar(value: Record<string, unknown>): ReaderToolbarPreferences {
  return {
    version: 1,
    fontSize: readerSizes.find((v) => v === value.fontSize) ?? defaultTypography.fontSize,
    fontFamily: readerFaces.find((v) => v === value.fontFamily) ?? defaultTypography.fontFamily,
    fontWeight: readerWeights.find((v) => v === value.fontWeight) ?? defaultTypography.fontWeight,
    lineHeight: readerSpacing.find((v) => v === value.lineHeight) ?? defaultTypography.lineHeight,
    showVocabulary: value.showVocabulary !== false,
  };
}

export function readReaderPreferences(): ReaderPreferences {
  let value: Record<string, unknown> = {};
  try {
    value = readerRecord();
  } catch {
    // Report inaccessible storage only once the user tries to save.
  }
  const toolbar = record(value.toolbar);
  return {
    vocabularyDisplay: vocabularyDisplays.find((v) => v === value.vocabularyDisplay) ?? "both",
    showVocabularyDetails: value.showVocabularyDetails === true,
    toolbar: normalizeToolbar(toolbar.version === 1 ? toolbar : {}),
  };
}

export function saveReaderPreferences(patch: ReaderPatch): boolean {
  try {
    const current = readerRecord();
    const toolbar = record(current.toolbar);
    if (typeof toolbar.version === "number" && toolbar.version > 1) return false;
    const next = { ...current, ...patch };
    if (patch.toolbar) {
      const existing = toolbar.version === 1 ? toolbar : {};
      next.toolbar = { ...existing, ...normalizeToolbar({ ...existing, ...patch.toolbar }) };
    }
    window.localStorage.setItem(readerKey, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export const darkMedia = "(prefers-color-scheme: dark)";

export const themeInitializer = `(() => {
  let theme;
  try { theme = localStorage.getItem("${prefix}theme"); } catch {}
  const dark = theme === "dark" ||
    (theme !== "light" && window.matchMedia?.("${darkMedia}").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();`;
