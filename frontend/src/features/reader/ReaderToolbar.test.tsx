import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { Item } from "../../api/client";
import { PreferenceProvider } from "../../preferences/Preferences";
import { TopicsProvider } from "../topics/TopicsProvider";
import ReaderArticle from "./ReaderArticle";

vi.mock("@solidjs/router", () => ({ useBeforeLeave: () => {}, useLocation: () => ({}) }));
vi.mock("@solidjs/meta", () => ({ Title: () => null }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function fixture(item?: Item, response?: Promise<Response>) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("fetch", (url: string) =>
    String(url).endsWith("/vocabulary") ? response : Promise.resolve(Response.json({ items: [] })),
  );
  const view = render(() => (
    <PreferenceProvider>
      <TopicsProvider>
        <ReaderArticle item={item} language="zh-CN" title="Article" source="学习" />
      </TopicsProvider>
    </PreferenceProvider>
  ));
  const button = (name: string) => view.getByRole("button", { name });
  const panel = document.getElementById(
    button("Reading appearance").getAttribute("aria-controls")!,
  )!;
  // jsdom lacks the native popover API. Supply the browser's toggle events.
  const toggle = (newState: string) => {
    panel.style.display = newState === "open" ? "block" : "none";
    fireEvent(panel, Object.assign(new Event("toggle"), { newState }));
    flush();
  };
  panel.hidePopover = () => toggle("closed");
  const click = (name: string) => {
    fireEvent.click(button(name));
    flush();
  };
  const transcript = view.getByRole("region", { name: "Transcript" });
  return { view, button, click, transcript, toggle, panel };
}

it("applies live edits, respects limits and resets only typography in one write", () => {
  const save = vi.spyOn(Storage.prototype, "setItem");
  const { view, button, click, transcript, toggle, panel } = fixture();
  const trigger = button("Reading appearance");
  toggle("open");
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  click("Reset");
  expect(save).not.toHaveBeenCalled();
  for (let i = 0; i < 3; i++) click("Decrease text size");
  expect(button("Decrease text size")).toBeDisabled();
  for (let i = 0; i < 10; i++) click("Increase text size");
  expect(button("Increase text size")).toBeDisabled();
  expect(panel.querySelector("output")).toHaveTextContent("36 px");
  for (const name of ["Sans", "Bold", "2.1"]) {
    const radio = view.getByRole("radio", { name });
    fireEvent.click(radio);
    flush();
    expect(radio).toBeChecked();
  }
  expect(transcript).toHaveAttribute("data-face", "sans");
  button("Reset").focus();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  flush();
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  click("Vocabulary highlights");
  toggle("open");
  save.mockClear();
  click("Reset");
  expect(save).toHaveBeenCalledTimes(1);
  expect(JSON.parse(save.mock.calls[0][1]).toolbar).toEqual({
    version: 1,
    fontSize: 22,
    fontFamily: "serif",
    fontWeight: 400,
    lineHeight: 1.8,
    showVocabulary: false,
  });
  expect(button("Vocabulary highlights")).toHaveAttribute("aria-pressed", "false");
});

it("reports failed writes once and keeps changes in memory", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  const { view, click, transcript, toggle } = fixture();
  click("Vocabulary highlights");
  toggle("open");
  click("Increase text size");
  expect(transcript).toHaveAttribute("data-vocabulary", "hidden");
  expect(view.getByText("Changes apply to this session only.")).toBeVisible();
  expect(view.getByText("24 px")).toBeInTheDocument();
});

const matchingArticle = {
  id: "article",
  automaticVocabularyMatching: true,
  topicIds: [],
  languageCode: "zh-CN",
  readingStatus: "new",
} as unknown as Item;

it("shows progress when the vocabulary panel opens before automatic matching returns", async () => {
  const pending = Promise.withResolvers<Response>();
  const { view, click } = fixture(matchingArticle, pending.promise);
  view.container.querySelector<HTMLElement>(
    'aside[aria-label="Article vocabulary"]',
  )!.scrollIntoView = vi.fn();
  click("Article vocabulary");
  expect(view.getByText("Loading linked words…")).toBeVisible();
  pending.resolve(Response.json({ sourceText: "学习", items: [], annotations: [] }));
  await view.findByText("No words linked to this article yet.");
  expect(view.queryByText("Loading linked words…")).toBeNull();
});

it("suppresses late vocabulary results and clears the last hover before restoring cues", async () => {
  const pending = Promise.withResolvers<Response>();
  const { view, click, transcript } = fixture(matchingArticle, pending.promise);
  click("Vocabulary highlights");
  pending.resolve(
    Response.json({
      sourceText: "学习",
      items: [{ id: "word", word: "学习", status: "LEARNING", meaning: "Study" }],
      annotations: [{ start: 0, end: 2, vocabularyId: "word" }],
    }),
  );
  const word = await waitFor(() => {
    const span = transcript.querySelector("[data-vocabulary-id]");
    expect(span).toBeTruthy();
    return span!;
  });
  fireEvent.pointerOver(word);
  flush();
  expect(view.queryByRole("tooltip")).toBeNull();
  click("Vocabulary highlights");
  expect(view.queryByRole("tooltip")).toBeNull();
  fireEvent.pointerOver(word);
  flush();
  expect(view.getByRole("tooltip")).toHaveTextContent("Study");
  click("Vocabulary highlights");
  click("Vocabulary highlights");
  expect(view.queryByRole("tooltip")).toBeNull();
  expect(word.isConnected).toBe(true);
});
