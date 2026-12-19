import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { Item, SeriesSummary, SeriesDetails } from "../src/api/client";
import { publishedArticle } from "./readerFixture";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const navigation = (page: Page) => page.getByRole("navigation", { name: "Series navigation" });
const transcript = (page: Page) => page.getByRole("region", { name: "Transcript" });
const path = (item: Item) => "/items/" + item.id;
const resume = (item: Item) => "taotale.playback.v1." + item.id + "." + item.audioAssetId;
const chinese = "  第一行𠀀。🙂\r\n\r\n第二行，保留空行。\t ";
const korean = "  첫 줄이에요.🙂\n\n둘째 줄도 그대로예요.\r ";

async function series(request: APIRequestContext, languageCode: Item["languageCode"] = "zh-CN") {
  const title = "Book " + crypto.randomUUID().slice(0, 8);
  const created = await request.post("/api/v1/series", { data: { title, languageCode } });
  expect(created.status()).toBe(201);
  const parent = (await created.json()) as SeriesSummary;
  const api = "/api/v1/series/" + parent.id;
  async function chapter(title: string, source = languageCode === "zh-CN" ? chinese : korean) {
    const url = await publishedArticle(request, languageCode, source, {
      title,
      seriesId: parent.id,
    });
    return (await (await request.get(url)).json()) as Item;
  }
  async function draft(title: string | null) {
    const response = await request.post("/api/v1/items", {
      data: { languageCode, title, seriesId: parent.id },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as Item;
  }
  async function details() {
    return (await (await request.get(api)).json()) as SeriesDetails;
  }
  async function version() {
    return (await details()).series.version;
  }
  async function move(item: Item, destination?: SeriesSummary) {
    const response = await request.put("/api/v1" + path(item) + "/series", {
      data: {
        expectedSeriesId: parent.id,
        expectedSourceVersion: await version(),
        seriesId: destination?.id ?? null,
        expectedDestinationVersion: destination?.version ?? null,
      },
    });
    expect(response.ok()).toBe(true);
  }
  return { parent, api, chapter, draft, details, version, move };
}

test("keeps live Reader settings, playback and scroll position across appearance edits", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const book = await series(request);
  const word = "茶馆" + crypto.randomUUID().slice(0, 6);
  expect(
    (await request.post("/api/v1/vocabulary", { data: { languageCode: "zh-CN", word } })).status(),
  ).toBe(201);
  const source = `早上好。今天天气很好。我们去${word}喝茶吧。\n`.repeat(60).slice(0, 1500);
  const first = await book.chapter("茶馆里的故事".repeat(12), source);
  const second = await book.chapter("Second");
  await page.goto(path(first));
  const aa = button(page, "Reading appearance");
  const eye = button(page, "Vocabulary highlights");
  const panel = page.getByRole("region", { name: "Reading appearance" });
  const body = transcript(page);
  const audio = page.locator("audio");
  await expect(button(page, "Play")).toBeEnabled();
  await expect(body.locator("[data-vocabulary-id]").first()).toBeVisible();
  await expect(body).toHaveCSS("font-size", "22px");
  await expect(eye).toHaveAttribute("aria-pressed", "true");
  const original = await body.elementHandle();
  const player = await audio.elementHandle();
  const requests: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith(path(first)) || req.url().includes("/vocabulary"))
      requests.push(req.url());
  });
  await page.getByLabel("Playback speed").selectOption("0.75");
  await button(page, "Play").click();
  await expect(button(page, "Pause")).toBeVisible();
  await aa.press("Space");
  await expect(panel).toBeVisible();
  await button(page, "Increase text size").click({ clickCount: 2 });
  await panel.getByRole("radio", { name: "Serif" }).press("ArrowRight");
  await panel.getByRole("radio", { name: "Bold" }).click();
  await panel.getByRole("radio", { name: "2.1" }).click();
  await expect(body).toHaveCSS("font-size", "26px");
  await expect(body).toHaveCSS("line-height", "54.6px");
  await expect(body).toHaveCSS("font-weight", "700");
  await expect(body).toHaveCSS("font-family", /Microsoft YaHei/);
  await page.keyboard.press("Escape");
  await expect(aa).toBeFocused();
  await expect(panel).toBeHidden();
  await expect(body.locator('[data-active="true"]')).toHaveCount(1);
  expect(
    await player!.evaluate(
      (el: HTMLAudioElement) => el.isConnected && !el.paused && el.playbackRate === 0.75,
    ),
  ).toBe(true);
  await button(page, "Pause").click();
  const paused = await audio.evaluate((el: HTMLAudioElement) => el.currentTime);
  await aa.click();
  await eye.click();
  await expect(panel).toBeHidden();
  await expect(eye).toHaveAttribute("aria-pressed", "false");
  await aa.click();
  await page.evaluate(() => window.scrollBy(0, 1200));
  const anchor = await body.evaluateHandle((el) =>
    Array.from(el.querySelectorAll("[data-segment-index]")).find(
      (segment) => segment.getBoundingClientRect().bottom > 0,
    )!,
  );
  const top = () => anchor.evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  await button(page, "Increase text size").click();
  await expect(body).toHaveCSS("font-size", "28px");
  expect(Math.abs((await top()) - before)).toBeLessThan(2);
  expect(await original!.evaluate((el) => el.isConnected && el.textContent)).toBe(source);
  expect(await audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBe(paused);
  expect(requests).toEqual([]);
  await page.reload();
  await expect(body).toHaveCSS("font-size", "28px");
  await expect(eye).toHaveAttribute("aria-pressed", "false");
  await aa.click();
  await link(page, "Next").click();
  await expect(page).toHaveURL(path(second));
  await expect(panel).toBeHidden();
  await expect(body).toHaveCSS("font-size", "28px");
  await expect(eye).toHaveAttribute("aria-pressed", "false");
  await page.setViewportSize({ width: 384, height: 512 });
  await aa.click();
  await button(page, "Increase text size").click({ clickCount: 4 });
  await expect(button(page, "Increase text size")).toBeDisabled();
  await expect(body).toHaveCSS("font-size", "36px");
  const bounds = (await panel.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(384);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(
    (await page.getByRole("region", { name: "Article audio" }).boundingBox())!.y,
  );
  await button(page, "Reset").click();
  await page.reload();
  await expect(body).toHaveCSS("font-size", "22px");
  await expect(eye).toHaveAttribute("aria-pressed", "false");
});

test("strict chapter boundaries block drafts, picker follows a published UUID and preserves Library history", async ({
  page,
  request,
}) => {
  const { parent, chapter, draft } = await series(request, "ko-KR");
  const first = await chapter("Opening");
  const second = await chapter("Part two");
  await draft(null);
  const last = await chapter("Finale");
  const origin =
    "/library?languageCode=ko-KR&q=" +
    encodeURIComponent(parent.title.split(" ")[1]) +
    "&type=series&page=1";
  await page.goto(origin);
  await button(page, "Start reading").click();
  await expect(page).toHaveURL(path(first));
  await expect(button(page, "Previous")).toBeDisabled();
  await expect(link(page, "Next")).toHaveAttribute("href", path(second));
  await expect(link(page, parent.title)).toHaveAttribute("href", "/series/" + parent.id);
  await expect(button(page, "Play")).toBeEnabled();
  await link(page, "Next chapter · 2. Part two").click();
  await expect(page).toHaveURL(path(second));
  await expect(link(page, "Previous")).toHaveAttribute("href", path(first));
  await expect(button(page, "Next")).toBeDisabled();
  await expect(button(page, "Next")).toHaveAccessibleDescription(/next chapter is a draft/);
  await expect(page.getByText("Chapter 3 is still a draft.")).toBeVisible();
  const trigger = button(page, "Chapter 2 of 4");
  const count = await page.evaluate(() => history.length);
  await trigger.press("Enter");
  const picker = page.getByRole("region", { name: "Choose a chapter" });
  await expect(picker.getByRole("listitem")).toHaveCount(4);
  await expect(picker.locator("[aria-current=page]")).toBeFocused();
  await expect(picker.getByText("3. Untitled draft")).toBeVisible();
  await expect(picker.getByText("Draft", { exact: true })).toBeVisible();
  await expect(picker.getByRole("link")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => history.length)).toBe(count);
  await trigger.click();
  await expect(picker.locator("[aria-current=page]")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(link(page, "4. Finale")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(path(last));
  await expect(button(page, "Previous")).toHaveAccessibleDescription(/previous chapter is a draft/);
  await expect(button(page, "Next")).toBeDisabled();
  await expect(link(page, "Series overview · " + parent.title)).toHaveAttribute(
    "href",
    "/series/" + parent.id,
  );
  await expect(button(page, "Play")).toBeEnabled();
  expect(await transcript(page).textContent()).toBe(korean);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goBack();
  await expect(page).toHaveURL(path(second));
  await page.goForward();
  await expect(page).toHaveURL(path(last));
  await link(page, "Series overview · " + parent.title).click();
  await expect(button(page, "Manage Series")).toBeVisible();
  await link(page, "Back to Library").click();
  await expect(page).toHaveURL(origin);
});

test("Notes guards the whole Reader and each recording retains its own resume without autoplay", async ({
  page,
  request,
}) => {
  const book = await series(request);
  const first = await book.chapter("First", "早上好。今天天气很好。".repeat(80));
  const second = await book.chapter("Second");
  await page.goto(path(first));
  await expect(button(page, "Play")).toBeEnabled();
  const audio = page.locator("audio");
  const old = (await audio.elementHandle())!;
  await page.evaluate((key) => localStorage.setItem(key, "250"), resume(second));
  await page.getByLabel("Playback speed").selectOption("0.75");
  await button(page, "Play").click();
  await expect(button(page, "Reading status: In progress")).toBeVisible();
  await button(page, "Chapter 1 of 2").click();
  await expect(page.getByText("Current", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await button(page, "Favorite").click();
  await expect(button(page, "Remove from Favorites")).toBeEnabled();
  await page.emulateMedia({
    colorScheme: test.info().project.name === "tablet" ? "light" : "dark",
  });
  await button(page, "Notes").click();
  await button(page, "Edit Notes").click();
  const notes = page.getByRole("textbox", { name: "Notes" });
  await notes.fill("Keep this note");
  await link(page, "Next").click();
  const guard = page.getByRole("dialog", { name: "Leave with unsaved notes?" });
  await guard.getByRole("button", { name: "Stay" }).click();
  await expect(notes).toHaveValue("Keep this note");
  expect(await old.evaluate((el: HTMLAudioElement) => el.isConnected && !el.paused)).toBe(true);
  await link(page, "Next").click();
  await guard.getByRole("button", { name: "Save Notes & Leave" }).click();
  await expect(page).toHaveURL(path(second));
  await expect(button(page, "Play")).toBeEnabled();
  expect(
    await old.evaluate(
      (el: HTMLAudioElement) => !el.isConnected && el.paused && !el.hasAttribute("src"),
    ),
  ).toBe(true);
  expect(await transcript(page).textContent()).toBe(second.sourceText);
  await expect(audio).toHaveAttribute("src", new RegExp(second.audioAssetId + "$"));
  await expect(page.getByLabel("Playback speed")).toHaveValue("0.75");
  expect(await audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeCloseTo(0.25, 2);
  const saved = await page.evaluate((key) => Number(localStorage.getItem(key)), resume(first));
  expect(saved).toBeGreaterThan(0);
  await expect(button(page, "Notes")).toHaveAttribute("aria-expanded", "false");
  await button(page, "Notes").click();
  await button(page, "Edit Notes").click();
  await notes.fill("Discard this note");
  await link(page, "Previous").click();
  await guard.getByRole("button", { name: "Discard & Leave" }).click();
  await expect(page).toHaveURL(path(first));
  await expect(button(page, "Play")).toBeEnabled();
  expect(await audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeCloseTo(
    saved / 1000,
    2,
  );
  await button(page, "Notes").click();
  await expect(page.getByText("Keep this note")).toBeVisible();
  expect((await (await request.get("/api/v1" + path(second))).json()).notes).toBeNull();
  await audio.evaluate((el: HTMLAudioElement) => {
    el.currentTime = el.duration - 0.4;
  });
  await button(page, "Play").click();
  await expect(button(page, "Reading status: Completed")).toBeVisible();
  await expect(page).toHaveURL(path(first));
  expect(await audio.evaluate((el: HTMLAudioElement) => el.ended)).toBe(true);
  expect(await page.evaluate((key) => localStorage.getItem(key), resume(first))).toBeNull();
});

test("mounted order survives changes elsewhere and follows the displayed chapter after move and detach", async ({
  page,
  request,
  context,
}) => {
  const book = await series(request);
  const target = await series(request);
  const first = await book.chapter("Opening");
  const second = await book.chapter("Original next");
  const third = await book.chapter("New neighbor");
  const reads: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "GET" && /\/api\/v1\/(series|items)\/[^/?]+$/.test(r.url()))
      reads.push(r.url());
  });
  await page.goto(path(first));
  await expect(link(page, "Next")).toHaveAttribute("href", path(second));
  const other = await context.newPage();
  await other.goto("/series/" + book.parent.id);
  await button(other, "Manage Series").click();
  const handles = other.getByRole("button", { name: /^Reorder chapter/ });
  await handles.last().click();
  await handles.nth(1).click();
  await expect(other.getByText("Order saved.")).toBeVisible();
  await book.move(second, target.parent);
  await book.move(first);
  const version = await book.version();
  expect(
    (await request.patch(book.api, { data: { expectedVersion: version, title: "Renamed" } })).ok(),
  ).toBe(true);
  await other.close();
  await page.bringToFront();
  await button(page, "Reading status: Not started").click();
  await button(page, "In progress").click();
  await expect(button(page, "Reading status: In progress")).toBeVisible();
  await expect(link(page, book.parent.title)).toBeVisible();
  await expect(button(page, "Chapter 1 of 3")).toBeVisible();
  await expect(link(page, "Next")).toHaveAttribute("href", path(second));
  await link(page, "Next").click();
  await expect(page).toHaveURL(path(second));
  await expect(link(page, target.parent.title)).toBeVisible();
  await expect(button(page, "Chapter 1 of 1")).toBeVisible();
  expect(reads).toHaveLength(2);
  await page.goBack();
  await expect(page).toHaveURL(path(first));
  await expect(button(page, "Reading status: In progress")).toBeVisible();
  await expect(navigation(page)).toHaveCount(0);
  expect((await book.details()).chapters[0].itemId).toBe(third.id);
});

test("an interrupted destination aborts its read and cannot replace the restored article", async ({
  page,
  request,
}) => {
  const book = await series(request);
  const first = await book.chapter("First");
  const second = await book.chapter("Delayed", "新的一天。");
  const route = "/api/v1" + path(second);
  const gate = Promise.withResolvers<void>();
  const completed = Promise.withResolvers<void>();
  await page.addInitScript((url) => {
    const original = window.fetch;
    window.fetch = (target, options) => {
      if (target === url)
        options?.signal?.addEventListener("abort", () => {
          document.documentElement.dataset.cancelled = "yes";
        });
      return original(target, options);
    };
  }, route);
  await page.route("**" + route, async (r) => {
    try {
      const response = await r.fetch();
      await gate.promise;
      await r.fulfill({ response });
    } finally {
      completed.resolve();
    }
  });
  await page.goto(path(first));
  await expect(button(page, "Play")).toBeEnabled();
  const old = (await page.locator("audio").elementHandle())!;
  try {
    await link(page, "Next").click();
    await expect(page.getByText("Loading article…")).toBeVisible();
    await expect(transcript(page)).toHaveCount(0);
    expect(await old.evaluate((el: HTMLAudioElement) => el.paused && !el.hasAttribute("src"))).toBe(
      true,
    );
    await page.goBack();
    await expect(button(page, "Play")).toBeEnabled();
    await expect(page.locator("html")).toHaveAttribute("data-cancelled", "yes");
  } finally {
    gate.resolve();
  }
  await completed.promise;
  await expect(page).toHaveURL(path(first));
  expect(await transcript(page).textContent()).toBe(first.sourceText);
  await expect(page.locator("audio")).toHaveAttribute("src", new RegExp(first.audioAssetId + "$"));
});

test("stale links recover from deleted neighbors and parents without substituting another chapter", async ({
  page,
  request,
}) => {
  const book = await series(request);
  const current = await book.chapter("Current");
  const removed = await book.chapter("Removed");
  await book.chapter("Replacement");
  await page.goto(path(current));
  await expect(link(page, "Next")).toHaveAttribute("href", path(removed));
  const response = await request.delete("/api/v1" + path(removed), {
    params: { expectedSeriesId: book.parent.id, expectedSeriesVersion: await book.version() },
  });
  expect(response.status()).toBe(204);
  await link(page, "Next").click();
  await expect(page).toHaveURL(path(removed));
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.locator("audio")).toHaveCount(0);
  await page.goBack();
  await expect(button(page, "Chapter 1 of 2")).toBeVisible();
  expect(
    (
      await request.delete(book.api, { params: { expectedVersion: await book.version() } })
    ).status(),
  ).toBe(204);
  await link(page, book.parent.title).click();
  await expect(page.getByRole("heading", { name: "Series not found" })).toBeVisible();
  await page.goBack();
  await expect(button(page, "Play")).toBeEnabled();
  await expect(navigation(page)).toHaveCount(0);
});

test("a failed read can be retried but a replacement recording cannot attach to the old text", async ({
  page,
  request,
}) => {
  const book = await series(request);
  const item = await book.chapter("Original");
  const url = "**/api/v1" + path(item);
  await page.route(url, (r) => r.fulfill({ status: 503 }), { times: 1 });
  await page.route(url + "/audio?*", (r) => r.fulfill({ status: 404 }), { times: 1 });
  await page.goto(path(item));
  await expect(page.getByRole("heading", { name: "Article unavailable" })).toBeVisible();
  await button(page, "Retry").click();
  await expect(page.getByText("Audio unavailable. You can keep reading.")).toBeVisible();
  await page.route(
    url,
    (r) =>
      r.fulfill({
        json: {
          ...item,
          audioAssetId: crypto.randomUUID(),
          sourceText: "另一篇文章。",
          seriesContext: null,
        },
      }),
    { times: 1 },
  );
  await button(page, "Retry").click();
  await expect(page.getByText(/The recording changed/)).toBeVisible();
  await expect(page.locator("audio")).toHaveCount(0);
  expect(await transcript(page).textContent()).toBe(item.sourceText);
  await expect(button(page, "Chapter 1 of 1")).toBeVisible();
});

test("missing media and retry keep the mounted chapter list, manual override and unsaved Notes", async ({
  page,
  request,
}) => {
  const book = await series(request);
  const first = await book.chapter("First");
  const second = await book.chapter("Silent");
  await page.route("**/api/v1" + path(second) + "/audio?*", (r) => r.fulfill({ status: 404 }), {
    times: 1,
  });
  await page.goto(path(first));
  await link(page, "Next").click();
  await expect(page.getByText("Audio unavailable. You can keep reading.")).toBeVisible();
  expect(await transcript(page).textContent()).toBe(second.sourceText);
  await button(page, "Reading status: Not started").click();
  await button(page, "In progress").click();
  await expect(button(page, "Reading status: In progress")).toBeVisible();
  await button(page, "Notes").click();
  await button(page, "Edit Notes").click();
  const text = page.getByRole("textbox", { name: "Notes" });
  await text.fill("Unsent notes");
  await book.move(second);
  await button(page, "Retry").click();
  await expect(button(page, "Play")).toBeEnabled();
  await expect(button(page, "Chapter 2 of 2")).toBeVisible();
  await expect(text).toHaveValue("Unsent notes");
  await button(page, "Play").click();
  await expect
    .poll(() => page.locator("audio").evaluate((el: HTMLAudioElement) => el.ended))
    .toBe(true);
  await expect(button(page, "Reading status: In progress")).toBeVisible();
  await button(page, "Cancel").click();
  await page.reload();
  await expect(button(page, "Play")).toBeEnabled();
  await expect(navigation(page)).toHaveCount(0);
});

test("chapter revision preserves completion and filter context while replacing the old recording", async ({
  page,
  request,
}) => {
  const book = await series(request);
  const chapter = await book.chapter("Revise");
  const origin =
    "/library?languageCode=zh-CN&q=" + book.parent.title.split(" ")[1] + "&type=series&page=1";
  await page.goto(origin);
  await button(page, "Start reading").click();
  await button(page, "Reading status: Not started").click();
  await button(page, "Completed").click();
  await expect(button(page, "Reading status: Completed")).toBeVisible();
  await link(page, "Edit article").click();
  await link(page, "Edit Text & Voice").click();
  const revised = "新的一天。下次再见。";
  await page.getByLabel("Source text", { exact: true }).fill(revised);
  await button(page, "Save Revision").click();
  await expect(page.getByText("Revision saved", { exact: true })).toBeVisible();
  await button(page, "Generate Audio").click();
  await button(page, "Publish Revision").click();
  await expect(page).toHaveURL(path(chapter));
  await expect(button(page, "Reading status: Completed")).toBeVisible();
  await expect(button(page, "Chapter 1 of 1")).toBeVisible();
  await expect(button(page, "Play")).toBeEnabled();
  expect(await transcript(page).textContent()).toBe(revised);
  expect(await page.locator("audio").getAttribute("src")).not.toContain(chapter.audioAssetId!);
  await link(page, "Back to Library").click();
  await expect(page).toHaveURL(origin);
  await expect(button(page, "Read again")).toBeVisible();
});

test("the picker reveals the current chapter in a long list and a stale draft opens only in the Editor", async ({
  page,
  request,
}) => {
  const book = await series(request);
  const first = await book.chapter("First");
  for (let i = 0; i < 13; i++) await book.draft("Preparation " + i);
  const last = await book.chapter("Last");
  await page.goto(path(last));
  const trigger = button(page, "Chapter 15 of 15");
  await trigger.click();
  const picker = page.getByRole("region", { name: "Choose a chapter" });
  const current = picker.locator("[aria-current=page]");
  await expect(current).toBeFocused();
  await expect(current).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press("Home");
  const target = link(page, "1. First");
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport({ ratio: 0.95 });
  await page.route(
    "**/api/v1" + path(first),
    (r) =>
      r.fulfill({ json: { ...first, status: "draft", publishedAt: null, readingStatus: null } }),
    { times: 1 },
  );
  await target.click();
  await expect(page).toHaveURL(path(first));
  await expect(link(page, "Continue Editing")).toHaveAttribute(
    "href",
    "/create?draftId=" + first.id,
  );
  await expect(page.locator("audio")).toHaveCount(0);
  await expect(navigation(page)).toHaveCount(0);
});
