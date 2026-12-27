import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { TopicsProvider } from "../topics/TopicsProvider";
import { palette, topicPresets } from "../topics/topics";
import DraftEditor from "./DraftEditor";
import { emptyDraft, textLimits } from "./draft";

const api = vi.hoisted(() => ({
  apiGet: vi.fn(async () => ({ items: [] })),
  listVoices: vi.fn(async () => ({ items: [] })),
  createTopic: vi.fn(),
  createItem: vi.fn(),
  patchItem: vi.fn(),
}));
vi.mock("../../api/client", async (original) => ({
  ...(await original<typeof import("../../api/client")>()),
  ...api,
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@solidjs/router", () => ({
  useBeforeLeave: () => {},
  useLocation: () => ({ search: "" }),
  useNavigate: () => navigate,
}));
vi.mock("@solidjs/meta", () => ({ Title: () => null }));
vi.mock("../../preferences/Preferences", () => ({
  usePreferences: () => ({
    language: () => "zh-CN",
    languages: () => [{ code: "zh-CN", displayName: "Chinese" }],
    languageError: () => false,
  }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

function editor() {
  return render(() => (
    <TopicsProvider>
      <DraftEditor />
    </TopicsProvider>
  ));
}

it("opens private notes for a validation error and leaves them open when corrected", () => {
  const ui = editor();
  const notes = ui.getByLabelText("Notes");
  const section = notes.closest("details")!;
  expect(section.open).toBe(false);
  fireEvent.input(notes, { target: { value: "x".repeat(textLimits.notes + 1) } });
  flush();
  expect(section.open).toBe(true);
  notes.focus();
  fireEvent.input(notes, { target: { value: "corrected" } });
  flush();
  expect(section.open).toBe(true);
  expect(notes).toHaveFocus();
  ui.unmount();
});

it("a cancelled topic save cannot select the topic or close a reopened editor", async () => {
  const pending = Promise.withResolvers<unknown>();
  api.createTopic.mockReturnValueOnce(pending.promise);
  const ui = editor();
  const dialog = ui.container.querySelector<HTMLDialogElement>(
    'dialog[aria-label="Create topic"]',
  )!;
  dialog.showModal = () => (dialog.open = true);
  dialog.close = () => (dialog.open = false);
  const create = ui.getByRole("button", { name: "Create topic" });
  await waitFor(() => expect(create).toBeEnabled());
  fireEvent.click(create);
  flush();
  const name = ui.getByLabelText("Topic name");
  fireEvent.input(name, { target: { value: "First" } });
  flush();
  fireEvent.click(ui.getByRole("button", { name: "Save topic" }));
  flush();
  expect(api.createTopic).toHaveBeenCalledOnce();
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  flush();
  expect(dialog.open).toBe(false);
  fireEvent.click(create);
  flush();
  pending.resolve({ id: "first", name: "First", colors: palette(topicPresets.iris) });
  const topic = await ui.findByRole("checkbox", { name: "First" });
  expect(topic).not.toBeChecked();
  expect(dialog.open).toBe(true);
  expect(ui.getByLabelText("Topic name")).toHaveValue("");
  ui.unmount();
});

it("unlocks a confirmed draft when navigation never settles and patches it on the next save", async () => {
  const item = {
    ...emptyDraft("zh-CN"),
    id: "12345678-1234-1234-1234-123456789abc",
    status: "draft",
    version: 1,
    audioStatus: "NOT_GENERATED",
  };
  api.createItem.mockResolvedValueOnce(item);
  api.patchItem.mockResolvedValueOnce({ ...item, title: "Second", version: 2 });
  const ui = editor();
  const save = ui.getByRole("button", { name: "Save Draft" });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  fireEvent.click(save);
  await vi.advanceTimersByTimeAsync(0);
  flush();
  expect(navigate).toHaveBeenCalledOnce();
  const title = ui.getByLabelText("Title");
  expect(title).toBeDisabled();
  await vi.advanceTimersByTimeAsync(16_000);
  flush();
  expect(title).toBeEnabled();
  expect(ui.getByText(/draft was saved/i)).toBeVisible();
  fireEvent.input(title, { target: { value: "Second" } });
  flush();
  fireEvent.click(save);
  await vi.advanceTimersByTimeAsync(0);
  flush();
  expect(api.createItem).toHaveBeenCalledOnce();
  expect(api.patchItem).toHaveBeenCalledWith(
    item.id,
    { expectedVersion: 1, title: "Second" },
    expect.any(AbortSignal),
  );
  ui.unmount();
});
