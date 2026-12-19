import { createEffect, createRoot, createSignal, flush } from "solid-js";
import { expect, it } from "vitest";
import { createSelectionLookup } from "./selectionLookup";

it("only rechecks changed rows when selecting, replacing or clearing IDs", () => {
  const ids = Array.from({ length: 500 }, (_, i) => i);
  const reads: number[] = [];
  const checked = new Set<number>();
  const { setSelection, dispose } = createRoot((dispose) => {
    const [selection, setSelection] = createSignal(ids);
    const selected = createSelectionLookup(selection);
    for (const id of ids) {
      createEffect(
        () => {
          reads.push(id);
          return selected[id] === true;
        },
        (value) => {
          if (value) checked.add(id);
          else checked.delete(id);
        },
      );
    }
    return { setSelection, dispose };
  });
  try {
    flush();
    expect(checked.size).toBe(500);
    reads.length = 0;
    setSelection(ids.slice(1));
    flush();
    expect(reads).toEqual([0]);
    expect(checked.size).toBe(499);

    setSelection([0]);
    flush();
    reads.length = 0;
    setSelection([499]);
    flush();
    expect(reads.sort()).toEqual([0, 499]);
    expect([...checked]).toEqual([499]);
    setSelection([]);
    flush();
    expect(checked.size).toBe(0);
  } finally {
    dispose();
  }
});
