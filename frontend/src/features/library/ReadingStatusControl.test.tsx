import { cleanup, fireEvent, render, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { ReadingStatus } from "../../api/client";
import ReadingStatusControl from "./ReadingStatusControl";
import { useReadingStatus } from "./useReadingStatus";

afterEach(() => vi.unstubAllGlobals());

function fixture(readingStatus: ReadingStatus | null = "new") {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  let control!: ReturnType<typeof useReadingStatus>;
  function Article() {
    control = useReadingStatus(() => ({ id: "item", readingStatus }));
    return <ReadingStatusControl control={control} />;
  }
  const view = render(() => <Article />);
  function choose(text: string) {
    const menu = view.container.querySelector<HTMLElement>("[popover]")!;
    menu.hidePopover = vi.fn();
    const button = [...menu.querySelectorAll("button")].find(
      (button) => button.textContent === text,
    )!;
    fireEvent.click(button);
    flush();
  }
  return { view, control, fetch, choose };
}

const receipt = (readingStatus: ReadingStatus) => Response.json({ id: "item", readingStatus });

it("labels drafts without exposing a setter", () => {
  const { view, fetch } = fixture(null);
  expect(view.getByText("Draft")).toBeVisible();
  expect(view.queryByRole("button")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("cancels an outstanding reconciliation read when the article unmounts", async () => {
  const { fetch, choose } = fixture();
  const read = Promise.withResolvers<Response>();
  fetch.mockRejectedValueOnce(new Error("lost response")).mockReturnValueOnce(read.promise);
  choose("Completed");
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const signal = fetch.mock.calls[1][1]?.signal;
  expect(signal?.aborted).toBe(false);
  cleanup();
  expect(signal?.aborted).toBe(true);
  read.resolve(receipt("completed"));
});

it("serializes a manual reset after a delayed start, dropping queued and future automatic changes", async () => {
  const { view, control, fetch, choose } = fixture();
  const delayed = Promise.withResolvers<Response>();
  fetch.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(receipt("new"));
  control.automatic("in_progress", "asset");
  control.automatic("completed", "asset");
  flush();
  const trigger = view.getByRole("button", { name: "Reading status: Not started" });
  expect(trigger).toHaveAttribute("aria-busy", "true");
  choose("Not started");
  expect(trigger).toHaveFocus();
  expect(fetch).toHaveBeenCalledTimes(1);
  delayed.resolve(receipt("in_progress"));
  await waitFor(() => expect(trigger).not.toHaveAttribute("aria-busy"));
  control.automatic("in_progress", "asset");
  control.automatic("completed", "asset");
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
    { mode: "automatic", readingStatus: "in_progress", audioAssetId: "asset" },
    { mode: "manual", readingStatus: "new" },
  ]);
  expect(trigger).toHaveAccessibleName("Reading status: Not started");
});

it("keeps the confirmed state on rejection and retries the pinned automatic intent explicitly", async () => {
  const { view, control, fetch } = fixture();
  fetch
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(receipt("completed"));
  control.automatic("completed", "asset");
  await waitFor(() => expect(view.getByRole("alert")).toHaveTextContent("wasn’t saved"));
  expect(control.status()).toBe("new");
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(view.getByRole("button", { name: "Retry status" }));
  await waitFor(() => expect(control.status()).toBe("completed"));
  expect(fetch.mock.calls[1][1]?.body).toBe(fetch.mock.calls[0][1]?.body);
  control.automatic("in_progress", "asset");
  control.automatic("completed", "asset");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("reconciles a lost manual response without replaying it, even if the first check fails", async () => {
  const { view, fetch, choose } = fixture();
  fetch
    .mockRejectedValueOnce(new TypeError("lost response"))
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(receipt("completed"));
  choose("Completed");
  await waitFor(() => expect(view.getByRole("alert")).toHaveTextContent("unconfirmed"));
  fireEvent.click(view.getByRole("button", { name: "Check status" }));
  await waitFor(() =>
    expect(view.getByRole("button", { name: "Reading status: Completed" })).toBeVisible(),
  );
  expect(view.queryByRole("alert")).toBeNull();
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([
    "/api/v1/items/item/reading-status",
    "/api/v1/items/item",
    "/api/v1/items/item",
  ]);
});

it("discards a retry for a replaced recording after an uncertain write", async () => {
  const { view, control, fetch } = fixture();
  fetch
    .mockResolvedValueOnce(new Response(null, { status: 504 }))
    .mockResolvedValueOnce(
      Response.json({ id: "item", readingStatus: "in_progress", audioAssetId: "replacement" }),
    );
  control.automatic("completed", "old");
  await waitFor(() => expect(control.status()).toBe("in_progress"));
  expect(view.queryByRole("alert")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("can complete after an unconfirmed start without resending the start", async () => {
  const { view, control, fetch } = fixture();
  fetch
    .mockRejectedValueOnce(new TypeError("lost response"))
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(receipt("completed"));
  control.automatic("in_progress", "asset");
  await waitFor(() => expect(view.getByRole("alert")).toHaveTextContent("unconfirmed"));
  control.automatic("completed", "asset");
  await waitFor(() => expect(control.status()).toBe("completed"));
  expect(view.queryByRole("alert")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toEqual({
    mode: "automatic",
    readingStatus: "completed",
    audioAssetId: "asset",
  });
});
