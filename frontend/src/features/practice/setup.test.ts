import { afterEach, expect, it, vi } from "vitest";
import { createStore, flush } from "solid-js";
import { customFilters, initialFilters, readSettings, saveSettings, sizes } from "./setup";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("remembers only size and direction per language and workflow", () => {
  const defaults = { direction: "RECOGNITION", size: "30" };
  for (const size of sizes) {
    const settings = { direction: "ACTIVE_RECALL" as const, size };
    saveSettings("zh-CN", "CUSTOM", settings);
    expect(readSettings("zh-CN", "CUSTOM")).toEqual(settings);
    expect(readSettings("ko-KR", "CUSTOM")).toEqual(defaults);
    expect(readSettings("zh-CN", "DAILY_REVIEW")).toEqual(defaults);
  }
  localStorage.setItem("taotale.practice.zh-CN.CUSTOM", '{"size":"12","direction":"MIXED"}');
  expect(readSettings("zh-CN", "CUSTOM")).toEqual({ ...defaults, direction: "MIXED" });
  localStorage.setItem("taotale.practice.zh-CN.CUSTOM", "{");
  expect(readSettings("zh-CN", "CUSTOM")).toEqual(defaults);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("denied");
  });
  expect(() => saveSettings("zh-CN", "CUSTOM", { size: "10", direction: "MIXED" })).not.toThrow();
});

it("omits unrestricted filters and validates whole positive thresholds before preview", () => {
  expect(customFilters(initialFilters())).toEqual({ status: "LEARNING" });
  for (const failures of ["0", "-1", "1.2", "1e2", " ", "9007199254740992"]) {
    expect(customFilters({ ...initialFilters(), failures })).toBeUndefined();
  }
  const selection = { status: "ALL" as const, topicIds: ["a", "b"], libraryItemIds: ["c", "d"] };
  expect(customFilters({ ...selection, failures: "2" })).toEqual({
    ...selection,
    minimumPreviousFailures: 2,
  });
});

it("keeps a submitted filter snapshot independent of later edits", () => {
  const [filters, setFilters] = createStore({
    ...initialFilters(),
    topicIds: ["topic"],
    libraryItemIds: ["item"],
  });
  const submitted = customFilters(filters);
  setFilters((draft) => {
    draft.topicIds.push("another");
    draft.libraryItemIds.length = 0;
    draft.status = "ACQUIRED";
  });
  flush();
  expect(customFilters(filters)).toEqual({ status: "ACQUIRED", topicIds: ["topic", "another"] });
  expect(submitted).toEqual({ status: "LEARNING", topicIds: ["topic"], libraryItemIds: ["item"] });
});
