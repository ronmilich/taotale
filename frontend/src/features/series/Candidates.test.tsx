import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";
import Candidates from "./Candidates";
import { moved } from "./useReorder";

afterEach(() => vi.unstubAllGlobals());

it("changes only the working order when moving a chapter in either direction", () => {
  const confirmed = Object.freeze(["a", "b", "c", "d"]);
  const pending = moved(confirmed, 0, 2);
  expect(pending).toEqual(["b", "c", "a", "d"]);
  expect(moved(pending, 2, 0)).toEqual(confirmed);
  expect(moved(confirmed, 1, 1)).toEqual(confirmed);
});

it("excludes the source Series and ignores a late response to a superseded search", async () => {
  const stale = Promise.withResolvers<Response>();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(
      Response.json({
        total: 2,
        pageSize: 8,
        series: [
          { id: "parent", title: "Source", version: 1 },
          { id: "other", title: "Other", version: 2 },
        ],
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const view = render(() => (
    <Candidates
      language="ko-KR"
      exclude="parent"
      render={(s) => <button type="button">{s.title}</button>}
    />
  ));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  fireEvent.input(view.getByRole("searchbox"), { target: { value: "  50%_  " } });
  await waitFor(() => expect(view.getByRole("button", { name: "Other" })).toBeVisible());
  expect(view.queryByText("Source")).toBeNull();
  expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(fetch.mock.calls[1][0]).toBe("/api/v1/series?languageCode=ko-KR&page=1&q=50%25_");
  stale.resolve(Response.json({ total: 0, pageSize: 8, series: [] }));
  await waitFor(() => expect(view.getByRole("button", { name: "Other" })).toBeVisible());
});

it("offers retry and requests only standalone items for the chosen language", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockRejectedValueOnce(new Error("Unavailable"))
    .mockResolvedValueOnce(
      Response.json({
        items: [{ id: "draft", title: null, status: "draft", version: 1 }],
        total: 1,
        pageSize: 8,
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const view = render(() => (
    <Candidates items language="zh-CN" render={(s) => <span>{s.title}</span>} />
  ));
  await waitFor(() => expect(view.getByRole("alert")).toBeVisible());
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(view.getByText("Untitled draft")).toBeVisible());
  const query = new URL(String(fetch.mock.calls[1][0]), "http://localhost").searchParams;
  expect(query.get("standaloneOnly")).toBe("true");
  expect(query.get("languageCode")).toBe("zh-CN");
});
