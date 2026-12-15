import { createSignal, onCleanup, type Accessor } from "solid-js";
import {
  ApiError,
  getItem,
  setItemReadingStatus,
  type Item,
  type ReadingStatus,
  type ReadingStatusChange,
} from "../../api/client";

type Failure = { change: ReadingStatusChange; uncertain: boolean };

function confirmedStatus(id: string, result: Pick<Item, "id" | "readingStatus">) {
  const status = result.readingStatus;
  if (
    result.id !== id ||
    (status !== "new" && status !== "in_progress" && status !== "completed")
  ) {
    throw new Error("Invalid reading status response");
  }
  return status;
}

function applies(change: ReadingStatusChange, status: ReadingStatus) {
  return change.mode === "manual" || (status !== "completed" && status !== change.readingStatus);
}

// One instance per mounted item. Only the confirmed status changes, never the
// Reader's item snapshot, recording, or local resume position.
export function useReadingStatus(
  item: Accessor<Pick<Item, "id" | "readingStatus"> | undefined>,
  onConfirmed?: () => void,
) {
  const [status, setStatus] = createSignal(() => item()?.readingStatus ?? null);
  const [pending, setPending] = createSignal(false);
  const [failure, setFailure] = createSignal<Failure>();
  // Finish already requested writes against their original item. A disposed
  // control no longer needs a reconciliation read or a projection refresh.
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  let manual = false;
  let running: ReadingStatusChange | undefined;
  let next: ReadingStatusChange | undefined;

  async function reconcile(id: string, change: ReadingStatusChange) {
    if (lifetime.signal.aborted) return;
    try {
      const latest = await getItem(
        id,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
      );
      if (lifetime.signal.aborted) return;
      const current = confirmedStatus(id, latest);
      setStatus(current);
      onConfirmed?.();
      if (change.mode === "automatic" && change.audioAssetId !== latest.audioAssetId) return;
      if (current !== change.readingStatus && applies(change, current)) {
        setFailure({ change, uncertain: false });
      }
    } catch {
      if (!lifetime.signal.aborted) setFailure({ change, uncertain: true });
    }
  }

  async function submit(id: string, change: ReadingStatusChange, checkOnly = false) {
    if (running) {
      // End supersedes start, and a manual selection supersedes either.
      next =
        running.mode === change.mode && running.readingStatus === change.readingStatus
          ? undefined
          : change;
      return;
    }
    running = change;
    setPending(true);
    setFailure(undefined);
    try {
      if (checkOnly) {
        await reconcile(id, change);
      } else {
        const result = await setItemReadingStatus(id, change);
        if (lifetime.signal.aborted) return;
        setStatus(confirmedStatus(id, result));
        onConfirmed?.();
      }
    } catch (error) {
      if (lifetime.signal.aborted) return;
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408
      ) {
        setFailure({ change, uncertain: false });
      } else {
        await reconcile(id, change);
      }
    } finally {
      running = undefined;
      const queued = next;
      next = undefined;
      if (queued) void submit(id, queued);
      else setPending(false);
    }
  }

  function choose(readingStatus: ReadingStatus) {
    const id = item()?.id;
    if (!id || !status()) return;
    manual = true;
    void submit(id, { mode: "manual", readingStatus });
  }

  function automatic(readingStatus: "in_progress" | "completed", audioAssetId: string) {
    const id = item()?.id;
    const current = status();
    const change = { mode: "automatic", readingStatus, audioAssetId } as const;
    // A real end can still complete the item even if the start was lost.
    // Repeating a failed event requires the explicit retry action.
    if (
      id &&
      !manual &&
      current &&
      applies(change, current) &&
      failure()?.change.readingStatus !== readingStatus
    )
      void submit(id, change);
  }

  function retry() {
    const id = item()?.id;
    const failed = failure();
    if (id && failed && !running) void submit(id, failed.change, failed.uncertain);
  }

  return { status, pending, failure, choose, automatic, retry };
}
