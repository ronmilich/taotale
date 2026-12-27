import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import Practice from "../../routes/practice/index";
import CustomFilters from "./CustomFilters";
import { initialFilters } from "./setup";

const api = vi.hoisted(() => ({
  practiceSummary: vi.fn(),
  practicePreview: vi.fn(),
  listItems: vi.fn(),
}));
vi.mock("../../api/client", async (original) => ({
  ...(await original<typeof import("../../api/client")>()),
  ...api,
}));
vi.mock("@solidjs/meta", () => ({ Title: () => null }));
vi.mock("@solidjs/router", () => ({
  useLocation: () => ({ query: {} }),
  useNavigate: () => () => {},
}));
vi.mock("../../preferences/Preferences", () => ({
  usePreferences: () => ({
    language: () => "zh-CN",
    languages: () => [{ code: "zh-CN", displayName: "Chinese" }],
    languageError: () => false,
  }),
}));
vi.mock("../topics/TopicsProvider", () => ({
  useTopics: () => ({ items: () => [], failed: () => false }),
}));

afterEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
});

const summary = { usableEntries: 5, dueCards: 3, eligibleNewCards: 2 };

it("keeps the current library choices visible while paging through custom filters", async () => {
  const next = Promise.withResolvers<unknown>();
  api.listItems
    .mockResolvedValueOnce({
      items: [{ id: "a", title: "First", languageCode: "zh-CN" }],
      page: 1,
      pageSize: 1,
      total: 2,
    })
    .mockReturnValueOnce(next.promise);
  const ui = render(() => (
    <CustomFilters language="zh-CN" value={initialFilters()} invalid={false} change={vi.fn()} />
  ));
  const first = await ui.findByText("First");
  const button = ui.getByLabelText("Next Library items");
  fireEvent.click(button);
  flush();
  expect(first).toBeInTheDocument();
  expect(button).toBeDisabled();
  expect(ui.getByText("Loading Library items…")).toBeInTheDocument();
  next.resolve({
    items: [{ id: "b", title: "Second", languageCode: "zh-CN" }],
    page: 2,
    pageSize: 1,
    total: 2,
  });
  await ui.findByText("Second");
  expect(first).not.toBeInTheDocument();
  expect(ui.getByLabelText("Previous Library items")).toBeEnabled();
  ui.unmount();
});

it("keeps the unfinished session mounted on focus until fresh data replaces it", async () => {
  const next = Promise.withResolvers<typeof summary>();
  api.practiceSummary
    .mockResolvedValueOnce({
      ...summary,
      unfinishedSession: {
        status: "PAUSED",
        workflow: "DAILY_REVIEW",
        languageCode: "zh-CN",
        progress: { ratedInitial: 1, initialSize: 5, pendingRetries: 0 },
      },
    })
    .mockReturnValueOnce(next.promise);
  const ui = render(() => <Practice />);
  const resume = await ui.findByRole("button", { name: "Resume" });
  const start = ui.getByRole("button", { name: "Start Daily Review" });
  window.dispatchEvent(new Event("focus"));
  flush();
  expect(api.practiceSummary).toHaveBeenCalledTimes(2);
  expect(resume).toBeVisible();
  expect(start).toBeDisabled();
  next.resolve(summary);
  await waitFor(() => expect(start).toBeEnabled());
  expect(resume).not.toBeInTheDocument();
  ui.unmount();
});

it("keeps a matching preview usable during focus refresh but invalidates it for new filters", async () => {
  const preview = { matchingEntries: 5, eligibleCards: 5, plannedInitialSize: 5 };
  const refresh = Promise.withResolvers<typeof preview>();
  const filtered = Promise.withResolvers<typeof preview>();
  api.practiceSummary.mockResolvedValue(summary);
  api.practicePreview
    .mockResolvedValueOnce(preview)
    .mockReturnValueOnce(refresh.promise)
    .mockReturnValueOnce(filtered.promise);
  api.listItems.mockResolvedValue({ items: [], page: 1, pageSize: 8, total: 0 });
  const ui = render(() => <Practice />);
  fireEvent.click(ui.getByRole("button", { name: "Custom Practice" }));
  const start = await ui.findByRole("button", { name: "Start Custom Practice" });
  await waitFor(() => expect(start).toBeEnabled());
  window.dispatchEvent(new Event("focus"));
  flush();
  expect(api.practicePreview).toHaveBeenCalledTimes(2);
  expect(start).toBeEnabled();
  expect(ui.queryByText("Loading preview…")).toBeNull();
  fireEvent.input(ui.getByLabelText("Minimum previous failures"), { target: { value: "2" } });
  flush();
  expect(start).toBeDisabled();
  expect(ui.getByText("Loading preview…")).toBeVisible();
  window.dispatchEvent(new Event("focus"));
  flush();
  expect(start).toBeDisabled();
  filtered.resolve({ ...preview, plannedInitialSize: 0 });
  await ui.findByText("No cards match these filters.");
  refresh.resolve(preview);
  await refresh.promise;
  flush();
  expect(start).toBeDisabled();
  ui.unmount();
});
