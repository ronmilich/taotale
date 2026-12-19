import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, it, vi } from "vitest";
import ReviewEditor from "./ReviewEditor";

it("preserves typed values while switching between omit, clear and supply", () => {
  const save = vi.fn();
  const view = render(() => (
    <ReviewEditor
      row={{ rowId: 0, classification: "NEW", selectedByDefault: true, issues: [] }}
      raw={JSON.stringify({ word: "书", reading: "shū", meaning: "book" })}
      language="zh-CN"
      busy={false}
      error=""
      save={save}
      cancel={vi.fn()}
    />
  ));
  const mode = (label: string, value: string) => {
    fireEvent.change(view.getByLabelText(label + " action"), { target: { value } });
    flush();
  };
  const meaning = view.getByLabelText("Meaning value");
  fireEvent.input(meaning, { target: { value: "new meaning" } });
  flush();
  mode("Pinyin", "omit");
  mode("Note", "clear");
  mode("Meaning", "clear");
  const apply = view.getByRole("button", { name: "Apply edits" });
  fireEvent.click(apply);
  expect(save).toHaveBeenLastCalledWith({ word: "书", meaning: null, note: null });
  mode("Meaning", "value");
  expect(view.getByLabelText("Meaning value")).toHaveValue("new meaning");
  fireEvent.click(apply);
  expect(save).toHaveBeenLastCalledWith({ word: "书", meaning: "new meaning", note: null });
  view.unmount();
});
