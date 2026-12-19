import type { PracticeConfig, PracticeFilters } from "../../api/client";
import type { Language } from "../../preferences/storage";

export const sizes = ["10", "30", "50", "100", "ALL"] as const;
export const directions = [
  { value: "RECOGNITION", label: "Recognition", hint: "Word → meaning" },
  { value: "ACTIVE_RECALL", label: "Active Recall", hint: "Meaning → word" },
  { value: "MIXED", label: "Mixed", hint: "Both directions" },
] as const;
export const workflows = { DAILY_REVIEW: "Daily Review", CUSTOM: "Custom Practice" };
export type Workflow = PracticeConfig["workflow"];
export type Settings = Pick<PracticeConfig, "direction" | "size">;

function preferenceKey(language: Language, workflow: Workflow) {
  return `taotale.practice.${language}.${workflow}`;
}

export function readSettings(language: Language, workflow: Workflow): Settings {
  let saved: Partial<Settings> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(preferenceKey(language, workflow)) ?? "null");
  } catch {
    // Storage may be unavailable or contain an older format.
  }
  return {
    direction: directions.find((d) => d.value === saved?.direction)?.value ?? "RECOGNITION",
    size: sizes.find((size) => size === saved?.size) ?? "30",
  };
}

export function saveSettings(language: Language, workflow: Workflow, settings: Settings) {
  try {
    localStorage.setItem(
      preferenceKey(language, workflow),
      JSON.stringify({
        direction: settings.direction,
        size: settings.size,
      }),
    );
  } catch {
    // The current setup remains usable without local storage.
  }
}

export function initialFilters() {
  return {
    status: "LEARNING" as PracticeFilters["status"],
    topicIds: [] as string[],
    libraryItemIds: [] as string[],
    failures: "",
  };
}

export type Filters = ReturnType<typeof initialFilters>;

export function customFilters(input: Filters): PracticeFilters | undefined {
  const { status, topicIds, libraryItemIds, failures } = input;
  const result: PracticeFilters = { status };
  // A retry must submit the same IDs even if the user has since edited the filters.
  if (topicIds.length) result.topicIds = [...topicIds];
  if (libraryItemIds.length) result.libraryItemIds = [...libraryItemIds];
  if (failures !== "") {
    const minimum = Number(failures);
    if (!/^\d+$/.test(failures) || !Number.isSafeInteger(minimum) || minimum < 1) return;
    result.minimumPreviousFailures = minimum;
  }
  return result;
}
