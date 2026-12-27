import { createEffect, createSignal, onCleanup } from "solid-js";
import { ApiError, reorderChapters, type Chapter, type SeriesSummary } from "../../api/client";

export function moved<T>(entries: readonly T[], from: number, to: number) {
  const result = [...entries];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}

type Picked = { id: string; from: number; to: number; version: number };
type Pointer = { id: number; x: number; y: number; start: Picked; dragging: boolean };

export function useReorder(options: {
  series: () => SeriesSummary;
  chapters: () => Chapter[];
  blocked: () => boolean;
  refresh: () => Promise<boolean>;
}) {
  const [picked, setPicked] = createSignal<Picked>();
  const [pending, setPending] = createSignal<Chapter[]>();
  const [notice, setNotice] = createSignal("");
  let pointer: Pointer | undefined;
  let suppressClick = false;
  let frame = 0;
  let disposed = false;

  const focus = (id: string) =>
    requestAnimationFrame(() => {
      if (disposed) return;
      const handle = document.getElementById("move-" + id);
      if (handle) handle.focus();
      else document.getElementById("manage-series")?.focus();
    });
  const start = (id: string, index: number) => ({
    id,
    from: index,
    to: index,
    version: options.series().version,
  });
  function preview(move: Picked) {
    setPicked(move);
    setNotice(
      move.to < 0
        ? "Outside the list. Release to cancel."
        : "Chapter " +
            (move.from + 1) +
            " picked up. Position " +
            (move.to + 1) +
            " of " +
            options.chapters().length +
            ".",
    );
  }
  function stopPointer() {
    pointer = undefined;
    cancelAnimationFrame(frame);
  }
  function cancel() {
    const id = picked()?.id ?? pointer?.start.id;
    stopPointer();
    setPicked(undefined);
    if (id) {
      setNotice("Move cancelled.");
      focus(id);
    }
  }
  createEffect(
    () => picked()?.version,
    (version) => {
      if (!version) return;
      function escape(event: KeyboardEvent) {
        if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
      }
      window.addEventListener("keydown", escape);
      return () => window.removeEventListener("keydown", escape);
    },
  );
  onCleanup(() => {
    disposed = true;
    stopPointer();
  });

  async function place(move: Picked) {
    setPicked(undefined);
    if (move.to < 0 || move.to === move.from) {
      setNotice("Order unchanged.");
      focus(move.id);
      return;
    }
    const series = options.series();
    if (
      options.blocked() ||
      pending() ||
      series.version !== move.version ||
      options.chapters()[move.from]?.itemId !== move.id
    ) {
      setNotice("The list changed. Pick up the chapter again.");
      focus(move.id);
      return;
    }
    const next = moved(options.chapters(), move.from, move.to);
    setPending(next);
    setNotice("Saving position " + (move.to + 1) + "…");
    let failure = "";
    try {
      await reorderChapters(series.id, {
        expectedVersion: move.version,
        orderedItemIds: next.map((c) => c.itemId),
      });
    } catch (error) {
      failure =
        error instanceof ApiError && error.status === 409
          ? "The Series changed."
          : "Could not confirm the new order.";
    }
    if (disposed) return;
    const loaded = await options.refresh().catch(() => false);
    if (disposed) return;
    setPending(undefined);
    // The page already shows a Retry control if the details read failed.
    setNotice(
      failure && loaded
        ? failure + " Review the latest order and try again."
        : failure || "Order saved.",
    );
    focus(move.id);
  }
  function click(event: MouseEvent, id: string, index: number) {
    if (suppressClick && event.detail) {
      suppressClick = false;
      return;
    }
    activate(id, index);
  }
  function activate(id: string, index: number) {
    if (options.blocked() || pending()) return;
    const current = picked();
    if (!current) preview(start(id, index));
    else void place({ ...current, to: current.id === id ? current.to : index });
  }
  function key(event: KeyboardEvent, id: string) {
    const current = picked();
    if (!current || current.id !== id || pointer) return;
    const last = options.chapters().length - 1;
    const to =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : event.key === "ArrowDown"
            ? Math.min(last, current.to + 1)
            : event.key === "ArrowUp"
              ? Math.max(0, current.to - 1)
              : undefined;
    if (to === undefined) return;
    event.preventDefault();
    preview({ ...current, to });
    document
      .getElementById("move-" + options.chapters()[to].itemId)
      ?.scrollIntoView({ block: "nearest" });
  }
  function down(event: PointerEvent, id: string, index: number) {
    if (!event.isPrimary || event.button !== 0 || options.blocked() || pending()) return;
    suppressClick = false;
    pointer = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: start(id, index),
      dragging: false,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  function hit(x: number, y: number) {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-chapter-index]");
    return row ? Number(row.dataset.chapterIndex) : -1;
  }
  function move(event: PointerEvent) {
    const p = pointer;
    if (!p || p.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!p.dragging && Math.hypot(x - p.x, y - p.y) < 6) return;
    p.dragging = true;
    suppressClick = true;
    cancelAnimationFrame(frame);
    const update = () => {
      if (pointer !== p) return;
      const to = hit(x, y);
      if (picked()?.to !== to || picked()?.id !== p.start.id) preview({ ...p.start, to });
      const dy = y < 48 ? -12 : y > window.innerHeight - 48 ? 12 : 0;
      if (dy && to >= 0) {
        window.scrollBy(0, dy);
        frame = requestAnimationFrame(update);
      }
    };
    update();
  }
  function up(event: PointerEvent) {
    const p = pointer;
    if (!p || p.id !== event.pointerId) return;
    stopPointer();
    const to = hit(event.clientX, event.clientY);
    if (p.dragging) void place({ ...p.start, to });
    else if (event.pointerType === "touch") {
      // A tap immediately after a drag can end without a compatibility click.
      // Consume it here and ignore the click on browsers that send both.
      suppressClick = true;
      if (to === p.start.from) activate(p.start.id, to);
    }
  }
  function lost(event: PointerEvent) {
    if (pointer?.id === event.pointerId) cancel();
  }
  return { picked, pending, notice, click, key, down, move, up, lost, cancel };
}
