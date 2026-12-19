import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { PracticeSession } from "../../api/client";
import Results from "./Results";

const getResults = vi.hoisted(() => vi.fn());
vi.mock("../../api/client", async (original) => ({
  ...(await original<typeof import("../../api/client")>()),
  getPracticeResults: getResults,
  practiceSummary: async () => ({ dueCards: 0, eligibleNewCards: 0 }),
}));

afterEach(() => {
  getResults.mockReset();
});

const session = {
  sessionId: "session",
  version: 1,
  languageCode: "zh-CN",
  direction: "RECOGNITION",
  status: "COMPLETED",
  progress: { ratedInitial: 7, initialSize: 7 },
} as PracticeSession;

function page(words: string[], nextCursor: string | null) {
  return {
    session,
    initialRatings: { again: 0, hard: 7, good: 0, easy: 0 },
    difficultTotal: 7,
    difficultCards: words.map((word) => ({
      word,
      direction: "RECOGNITION",
      outcome: "INITIAL_HARD",
      againCount: 0,
      hardCount: 1,
    })),
    nextCursor,
  };
}

async function history() {
  const first = page(["一", "二", "三", "四", "五"], "second");
  getResults.mockResolvedValueOnce(first);
  const refresh = vi.fn();
  const view = render(() => (
    <Results
      session={session}
      language="Chinese"
      disabled={false}
      start={vi.fn()}
      custom={vi.fn()}
      refresh={refresh}
    />
  ));
  const expand = await view.findByRole("button", { name: "Show all" });
  return { view, expand, first, refresh };
}

it("resumes after a partial failure and retains the expanded pages without mutating the first response", async () => {
  const { view, expand, first } = await history();
  getResults
    .mockResolvedValueOnce(page(["六"], "third"))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(page(["七"], null));
  const firstRow = view.getAllByRole("listitem")[0];
  fireEvent.click(expand);
  const retry = await view.findByRole("button", { name: "Retry remaining cards" });
  expect(view.getAllByRole("listitem")).toHaveLength(6);
  fireEvent.click(retry);
  await view.findByText("七");
  expect(view.getAllByRole("listitem")).toHaveLength(7);
  expect(view.getAllByRole("listitem")[0]).toBe(firstRow);
  fireEvent.click(view.getByRole("button", { name: "Show fewer" }));
  flush();
  expect(view.getAllByRole("listitem")).toHaveLength(5);
  fireEvent.click(view.getByRole("button", { name: "Show all" }));
  flush();
  expect(view.getAllByRole("listitem")).toHaveLength(7);
  expect(first.difficultCards).toHaveLength(5);
  expect(getResults.mock.calls.map((call) => call[2])).toEqual([
    undefined,
    "second",
    "third",
    "third",
  ]);
  view.unmount();
});

it("refreshes instead of appending cards from a different session version", async () => {
  const { view, expand, refresh } = await history();
  getResults.mockResolvedValueOnce({ ...page(["六"], null), session: { ...session, version: 2 } });
  fireEvent.click(expand);
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(view.getAllByRole("listitem")).toHaveLength(5);
  view.unmount();
});

it("aborts an outstanding page when the results are closed", async () => {
  const { view, expand, refresh } = await history();
  const pending = Promise.withResolvers<ReturnType<typeof page>>();
  getResults.mockReturnValueOnce(pending.promise);
  fireEvent.click(expand);
  const signal = getResults.mock.calls[1][1] as AbortSignal;
  view.unmount();
  expect(signal.aborted).toBe(true);
  pending.resolve(page(["六"], "third"));
  await pending.promise;
  expect(getResults).toHaveBeenCalledTimes(2);
  expect(refresh).not.toHaveBeenCalled();
});
