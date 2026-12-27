import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "./api/client";
import RevisionEditor from "./features/editor/RevisionEditor";
import Vocabulary from "./routes/vocabulary";

const api = vi.hoisted(() => ({
  listVocabulary: vi.fn(),
  getVocabularyStats: vi.fn(),
  getVocabulary: vi.fn(),
  patchVocabulary: vi.fn(),
  bulkVocabulary: vi.fn(),
  openRevision: vi.fn(),
  patchRevision: vi.fn(),
  listVoices: vi.fn(),
}));
vi.mock("./api/client", async (original) => ({
  ...(await original<typeof import("./api/client")>()),
  ...api,
}));
const beforeLeave = vi.hoisted(() => vi.fn());
vi.mock("@solidjs/router", () => ({
  useBeforeLeave: beforeLeave,
  useLocation: () => ({ search: "" }),
  useNavigate: () => () => {},
}));
vi.mock("@solidjs/meta", () => ({ Title: () => null }));
vi.mock("./preferences/Preferences", () => ({
  usePreferences: () => ({
    language: () => "zh-CN",
    languages: () => [{ code: "zh-CN", displayName: "Chinese" }],
    languageError: () => false,
  }),
}));
vi.mock("./features/topics/TopicsProvider", () => ({
  useTopics: () => ({ items: () => [], failed: () => false }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

it.each([
  ["乙", 1],
  ["甲", 2],
] as const)(
  "refreshes the open word 甲 only if the bulk change to %s includes it",
  async (selected, requests) => {
    const items = ["甲", "乙"].map((word) => ({
      id: word,
      word,
      languageCode: "zh-CN",
      topicIds: [],
      references: [],
      status: "LEARNING",
    }));
    api.listVocabulary.mockResolvedValue({ items, total: 2, pageSize: 10, page: 1 });
    api.getVocabulary.mockImplementation(async (id: string) =>
      items.find((item) => item.id === id),
    );
    api.getVocabularyStats.mockResolvedValue({
      total: 2,
      languageCode: "zh-CN",
      learning: 2,
      acquired: 0,
      referencedTexts: 0,
    });
    api.bulkVocabulary.mockResolvedValue({ affected: 1 });
    const ui = render(() => <Vocabulary />);
    fireEvent.click(await ui.findByRole("button", { name: "甲" }));
    await ui.findByRole("button", { name: "Edit word" });
    expect(api.getVocabulary).toHaveBeenCalledTimes(1);
    fireEvent.click(ui.getByLabelText("Select " + selected));
    fireEvent.click(await ui.findByText("Mark selected Acquired"));
    await ui.findByText(/1 word marked/);
    flush();
    expect(api.getVocabulary).toHaveBeenCalledTimes(requests);
    expect(api.listVocabulary).toHaveBeenCalledTimes(2);
    fireEvent.click(ui.getByRole("button", { name: "Next word" }));
    await ui.findByRole("heading", { name: "乙" });
    ui.unmount();
  },
);

it("compares word edits against the saved fields and only submits changed values", async () => {
  const entry = {
    id: "entry",
    word: "书",
    languageCode: "zh-CN",
    status: "LEARNING",
    meaning: "book",
    reading: "shū",
    note: "note",
    topicIds: ["topic"],
    references: [],
  };
  api.getVocabulary.mockResolvedValue(entry);
  api.listVocabulary.mockResolvedValue({ items: [entry], total: 1, pageSize: 10, page: 1 });
  api.getVocabularyStats.mockResolvedValue({
    languageCode: "zh-CN",
    total: 1,
    learning: 1,
    acquired: 0,
    referencedTexts: 0,
  });
  api.patchVocabulary.mockResolvedValue({ ...entry, note: null });
  const ui = render(() => <Vocabulary />);
  fireEvent.click(await ui.findByRole("button", { name: "书" }));
  fireEvent.click(await ui.findByRole("button", { name: "Edit word" }));
  const save = await ui.findByRole("button", { name: "Save changes" });
  expect(save).toBeDisabled();
  const meaning = ui.getByLabelText("Meaning");
  fireEvent.input(meaning, { target: { value: "books" } });
  flush();
  expect(save).toBeEnabled();
  fireEvent.input(meaning, { target: { value: "book" } });
  flush();
  expect(save).toBeDisabled();
  fireEvent.input(ui.getByLabelText("Note"), { target: { value: "" } });
  flush();
  fireEvent.click(save);
  await ui.findByText("“书” saved.");
  expect(api.patchVocabulary).toHaveBeenCalledWith(entry.id, { note: null });
  expect(api.getVocabulary).toHaveBeenCalledTimes(1);
  expect(entry.note).toBe("note");
  ui.unmount();
});

it("shows the server message when opening a revision fails", async () => {
  api.openRevision.mockRejectedValueOnce(new ApiError(409, "CONFLICT", "Article changed.", null));
  const ui = render(() => <RevisionEditor itemId="i" />);
  expect(await ui.findByRole("alert")).toHaveTextContent("Article changed.");
  ui.unmount();
});

const revision = {
  itemId: "i",
  id: "r",
  version: 1,
  languageCode: "zh-CN",
  sourceText: "a",
  voiceId: null,
  speakingRate: null,
  audioStatus: "NOT_GENERATED",
  audioGenerationId: null,
};

it("keeps the leave dialog open if Escape is pressed during a revision save", async () => {
  const pending = Promise.withResolvers<typeof revision>();
  api.openRevision.mockResolvedValue(revision);
  api.listVoices.mockResolvedValue({ items: [] });
  api.patchRevision.mockReturnValueOnce(pending.promise);
  const ui = render(() => <RevisionEditor itemId="i" />);
  fireEvent.input(await ui.findByLabelText("Source text"), { target: { value: "edited" } });
  flush();
  const dialog = ui.container.querySelector<HTMLDialogElement>(
    'dialog[aria-labelledby="revision-leave"]',
  )!;
  dialog.showModal = () => (dialog.open = true);
  dialog.close = () => (dialog.open = false);
  const retry = vi.fn();
  beforeLeave.mock.calls[0][0]({ preventDefault: vi.fn(), retry });
  flush();
  fireEvent.click(ui.getByRole("button", { name: "Save Revision & Leave" }));
  flush();
  const escape = new Event("cancel", { cancelable: true });
  fireEvent(dialog, escape);
  flush();
  expect(escape.defaultPrevented).toBe(true);
  expect(dialog.open).toBe(true);
  expect(retry).not.toHaveBeenCalled();
  pending.resolve({ ...revision, sourceText: "edited" });
  await ui.findByText("Revision saved");
  expect(retry).toHaveBeenCalledExactlyOnceWith(true);
  expect(dialog.open).toBe(false);
  ui.unmount();
});

it("keeps the voice catalog when editing and saving text in the same language", async () => {
  api.openRevision.mockResolvedValue(revision);
  api.patchRevision.mockResolvedValue({ ...revision, sourceText: "abcd", version: 2 });
  api.listVoices.mockResolvedValue({
    items: [
      { voiceId: "test", displayName: "Example voice", languageCode: "zh-CN", speakingRates: [1] },
    ],
  });
  const ui = render(() => <RevisionEditor itemId="i" />);
  await ui.findByText("Example voice");
  const area = ui.getByLabelText("Source text");
  for (const value of ["ab", "abc", "abcd"]) {
    fireEvent.input(area, { target: { value } });
    flush();
  }
  expect(api.listVoices).toHaveBeenCalledTimes(1);
  fireEvent.click(ui.getByRole("button", { name: "Save Revision" }));
  await ui.findByText("Revision saved");
  expect(api.patchRevision).toHaveBeenCalledWith("i", "r", {
    expectedVersion: 1,
    sourceText: "abcd",
    voiceId: null,
    speakingRate: null,
  });
  expect(api.listVoices).toHaveBeenCalledTimes(1);
  ui.unmount();
});
