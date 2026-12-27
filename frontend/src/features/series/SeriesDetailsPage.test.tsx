import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import SeriesDetailsPage from "./SeriesDetailsPage";

const api = vi.hoisted(() => ({
  getSeries: vi.fn(),
  deleteSeries: vi.fn(),
  reorderChapters: vi.fn(),
  setSeriesFavorite: vi.fn(),
}));
vi.mock("../../api/client", async (original) => ({
  ...(await original<typeof import("../../api/client")>()),
  ...api,
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@solidjs/router", () => ({
  useLocation: () => ({}),
  useNavigate: () => navigate,
}));
vi.mock("@solidjs/meta", () => ({ Title: () => null }));
vi.mock("../../preferences/Preferences", () => ({
  usePreferences: () => ({ languages: () => [] }),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

function details(ids: string[], version: number) {
  return {
    series: {
      id: "s",
      title: "Stories",
      languageCode: "zh-CN",
      topics: [],
      version,
      itemCount: ids.length,
      draftItemCount: ids.length,
      publishedItemCount: 0,
      isFavorite: false,
    },
    chapters: ids.map((id, i) => ({
      itemId: id,
      title: id,
      position: i + 1,
      publicationStatus: "draft",
    })),
  };
}

async function manage(ids: string[] = []) {
  api.getSeries.mockResolvedValueOnce(details(ids, 1));
  const ui = render(() => <SeriesDetailsPage id="s" />);
  fireEvent.click(await ui.findByRole("button", { name: "Manage Series" }));
  flush();
  return ui;
}

it.each(["success", "failure"])(
  "ignores a late delete %s after leaving the Series",
  async (outcome) => {
    const deletion = Promise.withResolvers<void>();
    api.deleteSeries.mockReturnValueOnce(deletion.promise);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const ui = await manage();
    fireEvent.click(ui.getByRole("button", { name: "Delete Series" }));
    expect(api.deleteSeries).toHaveBeenCalledOnce();
    ui.unmount();
    if (outcome === "success") deletion.resolve();
    else deletion.reject(new Error("Offline"));
    await deletion.promise.catch(() => {});
    flush();
    expect(navigate).not.toHaveBeenCalled();
    expect(api.getSeries).toHaveBeenCalledOnce();
  },
);

it("rechecks the chapter count after a conflict and returns to the Library on confirmed deletion", async () => {
  const ui = await manage(["First"]);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  api.deleteSeries
    .mockRejectedValueOnce(new ApiError(409, "CONFLICT", "Changed", null))
    .mockResolvedValueOnce(undefined);
  api.getSeries.mockResolvedValueOnce(details(["First", "Second"], 2));
  const remove = ui.getByRole("button", { name: "Delete Series" });
  fireEvent.click(remove);
  await ui.findByText(/The Series changed/);
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(remove);
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/library?languageCode=zh-CN", {
      replace: true,
    }),
  );
  expect(confirm.mock.calls[0][0]).toContain("1 chapter");
  expect(confirm.mock.calls[1][0]).toContain("2 chapters");
  ui.unmount();
});

it("keeps the saved order until a superseding favorite refresh confirms the chapters", async () => {
  const latest = Promise.withResolvers<ReturnType<typeof details>>();
  const ui = await manage(["First", "Second"]);
  api.reorderChapters.mockResolvedValueOnce({});
  api.setSeriesFavorite.mockResolvedValueOnce({ isFavorite: true });
  api.getSeries
    .mockImplementationOnce(
      (_id, signal: AbortSignal) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
    )
    .mockReturnValueOnce(latest.promise);
  fireEvent.click(ui.getByRole("button", { name: "Reorder chapter 1, First" }));
  flush();
  fireEvent.click(ui.getByRole("button", { name: "Reorder chapter 2, Second" }));
  await waitFor(() => expect(api.getSeries).toHaveBeenCalledTimes(2));
  expect(ui.getByText("1. Second")).toBeVisible();
  fireEvent.click(ui.getAllByRole("button", { name: "Favorite" })[0]);
  await waitFor(() => expect(api.getSeries).toHaveBeenCalledTimes(3));
  flush();
  expect(api.getSeries.mock.calls[1][1].aborted).toBe(true);
  expect(ui.getByText("Saving position 2…")).toBeVisible();
  expect(ui.getByText("1. Second")).toBeVisible();
  latest.resolve(details(["Second", "First"], 2));
  expect(await ui.findByText("Order saved.")).toBeVisible();
  expect(ui.getByText("1. Second")).toBeVisible();
  ui.unmount();
});
