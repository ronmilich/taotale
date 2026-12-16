import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import LibraryContentImport from "./LibraryContentImport";

const reload = vi.fn();
vi.mock("../topics/TopicsProvider", () => ({ useTopics: () => ({ reload }) }));
vi.mock("@solidjs/router", () => ({ useBeforeLeave: () => {} }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  reload.mockClear();
});
const body = '{"items":[],"series":[{"title":"A","languageCode":"zh-CN","items":[]}]}';
const counts = {
  standaloneItemsCreated: 0,
  seriesCreated: 1,
  chaptersCreated: 0,
  topicsCreated: 0,
};

function fixture() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const view = render(() => <LibraryContentImport />);
  const input = view.getByLabelText("Items & Series JSON");
  fireEvent.input(input, { target: { value: body } });
  flush();
  function click(name: string) {
    fireEvent.click(view.getByRole("button", { name }));
    flush();
  }
  return { view, input, fetch, click };
}

it("keeps an inconsistent receipt recoverable and reloads Topics only on confirmation", async () => {
  const { view, fetch, input, click } = fixture();
  fetch
    .mockResolvedValueOnce(Response.json({ ...counts, seriesCreated: 0 }))
    .mockResolvedValueOnce(Response.json(counts));
  click("Import");
  await waitFor(() => expect(view.getByRole("alert")).toHaveTextContent("unknown"));
  expect(input).toHaveAttribute("readonly");
  expect(reload).not.toHaveBeenCalled();
  click("Recover import");
  await waitFor(() => expect(view.getByText("Import complete")).toBeVisible());
  expect(reload).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[1][1]?.headers).toEqual(fetch.mock.calls[0][1]?.headers);
  expect(fetch.mock.calls[1][1]?.body).toEqual(body);
});

it("refuses a late recovery even if the first request never reached the server", async () => {
  const { view, fetch, input, click } = fixture();
  fetch.mockRejectedValueOnce(new Error("lost"));
  click("Import");
  await waitFor(() => expect(view.getByRole("alert")).toHaveTextContent("unknown"));
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 86400001);
  click("Recover import");
  expect(view.getByRole("alert")).toHaveTextContent("expired");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(input).toHaveValue(body);
  expect(input).toHaveAttribute("readonly");
});
