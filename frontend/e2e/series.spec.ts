import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { SeriesSummary, SeriesDetails, Item } from "../src/api/client";

function library(request: APIRequestContext) {
  const prefix = crypto.randomUUID().slice(0, 8);
  const languageCode = "zh-CN";
  async function book(name = " Book") {
    const r = await request.post("/api/v1/series", {
      data: { languageCode, title: prefix + name },
    });
    expect(r.status()).toBe(201);
    return (await r.json()) as SeriesSummary;
  }
  async function draft(name: string, parent?: SeriesSummary) {
    const r = await request.post("/api/v1/items", {
      data: { languageCode, seriesId: parent?.id, title: prefix + name, sourceText: "早上好。" },
    });
    expect(r.status()).toBe(201);
    return (await r.json()) as Item;
  }
  async function details(id: string) {
    const r = await request.get("/api/v1/series/" + id);
    expect(r.status()).toBe(200);
    return (await r.json()) as SeriesDetails;
  }
  return { book, draft, details, prefix };
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const dialogButton = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("button", { name, exact: true });

test("shared dialog creates and edits a Series, retains dirty values and handles a stale edit", async ({
  page,
  request,
}) => {
  const title = "Book " + crypto.randomUUID().slice(0, 8);
  await page.goto("/library?languageCode=zh-CN");
  await button(page, "More creation options").click();
  await button(page, "New Series").click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByLabel("Title", { exact: true });
  const language = dialog.getByRole("combobox", { name: "Language", exact: true });
  await expect(input).toBeFocused();
  await button(page, "Create Series").click();
  await expect(dialog.getByRole("alert")).toHaveText("Give the Series a title.");
  await input.fill(title);
  await expect(language).toHaveValue("zh-CN");
  await language.selectOption("ko-KR");
  await dialog.getByLabel("Description (optional)").fill("Read this first");
  await dialog.getByLabel("Cover image").setInputFiles("src/features/library/hangzhou-tea.webp");
  await expect(dialog.getByRole("img", { name: "Cover preview" })).toBeVisible();
  await dialog.getByRole("checkbox").first().check();
  page.once("dialog", (d) => d.dismiss());
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue(title);
  await button(page, "Create Series").click();
  await expect(page).toHaveURL(/\/series\/[\da-f-]+$/);
  const path = new URL(page.url()).pathname;
  const info = (await (await request.get("/api/v1" + path)).json()).series as SeriesSummary;
  expect(info.languageCode).toBe("ko-KR");
  expect(info.topics).toHaveLength(1);
  expect(info.coverImageId).toBeTruthy();
  await expect(page.getByText("Empty", { exact: true })).toBeVisible();
  await expect(button(page, "Start reading")).toHaveCount(0);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.url().includes("/api/v1/series/")) writes.push(r.method());
  });
  await button(page, "Manage Series").click();
  await button(page, "Done managing").click();
  await expect(button(page, "Delete Series")).toHaveCount(0);
  expect(writes).toEqual([]);
  await button(page, "Manage Series").click();
  await button(page, "Edit details").click();
  await expect(language).toBeDisabled();
  await expect(input).toHaveValue(title);
  await input.fill(title + " revised");
  await button(page, "Remove cover").click();
  expect(
    (
      await request.patch("/api/v1" + path, {
        data: { expectedVersion: info.version, description: "External update" },
      })
    ).ok(),
  ).toBeTruthy();
  await button(page, "Save changes").click();
  await expect(dialog.getByText("External update", { exact: true })).toBeVisible();
  await expect(input).toHaveValue(title + " revised");
  await button(page, "Reapply changes").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: title + " revised" })).toBeVisible();
  await expect(page.getByText("External update")).toBeVisible();
  await expect(button(page, "Edit details")).toBeFocused();
});

test("ordinary Editor appends a chapter on Save Draft and direct publication in the stored language", async ({
  page,
  request,
}) => {
  const { book, details } = library(request);
  const parent = await book();
  const url = "/series/" + parent.id;
  await page.goto(url);
  await link(page, "Create new chapter").click();
  await expect(page).toHaveURL("/create?seriesId=" + parent.id);
  await expect(page.getByLabel("Item language", { exact: true })).toHaveAttribute("readonly", "");
  await expect(link(page, parent.title)).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill("Draft one");
  await button(page, "Save Draft").click();
  await expect(page).toHaveURL(/\/create\?draftId=/);
  await link(page, parent.title + " · Chapter 1").click();
  await expect(page.getByText("Draft only", { exact: true })).toBeVisible();
  await button(page, "Manage Series").click();
  await button(page, "Add chapters").click();
  await link(page, "Create new chapter").click();
  await page.getByLabel("Title", { exact: true }).fill("Published two");
  await page.getByLabel("Source text", { exact: true }).fill("今天的天气很好。");
  await button(page, "Generate Preview").click();
  await expect(button(page, "Publish to Library")).toBeEnabled();
  expect((await details(parent.id)).chapters).toHaveLength(1);
  await button(page, "Publish to Library").click();
  await expect(page).toHaveURL(/\/items\/[\da-f-]+$/);
  const { chapters } = await details(parent.id);
  expect(chapters.map((c) => c.publicationStatus)).toEqual(["draft", "published"]);
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(button(page, "Manage Series")).toBeVisible();
  await expect(link(page, "2. Published two")).toHaveAttribute(
    "href",
    "/items/" + chapters[1].itemId,
  );
  const row = page.locator("li").filter({ has: link(page, "2. Published two") });
  await row.getByRole("button", { name: "Favorite", exact: true }).click();
  await expect(row.getByRole("button", { name: "Remove from Favorites" })).toBeEnabled();
  await row.getByRole("button", { name: "Reading status: Not started" }).click();
  await button(page, "Completed").click();
  await expect(page.getByText("1 of 1 completed · 100%")).toBeVisible();
  await expect(button(page, "Read again")).toBeVisible();
  const latest = await details(parent.id);
  expect(latest.series.isFavorite).toBe(false);
  expect(latest.chapters[1].isFavorite).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button(page, "Read again").click();
  await expect(page).toHaveURL("/items/" + chapters[1].itemId);
  await expect(button(page, "Play")).toBeEnabled();
  await expect(button(page, "Reading status: Completed")).toBeVisible();
});

test("a deleted parent preserves unsaved text until an explicit standalone choice", async ({
  page,
  request,
}) => {
  const parent = await library(request).book();
  await page.goto("/create?seriesId=" + parent.id);
  const source = page.getByLabel("Source text", { exact: true });
  await source.fill("你好。");
  expect(
    (await request.delete("/api/v1/series/" + parent.id + "?expectedVersion=1")).status(),
  ).toBe(204);
  await button(page, "Save Draft").click();
  await button(page, "Continue as standalone").click();
  await expect(source).toHaveValue("你好。");
  await button(page, "Save Draft").click();
  await expect(page).toHaveURL(/\/create\?draftId=/);
  const id = new URL(page.url()).searchParams.get("draftId");
  const saved = await (await request.get("/api/v1/items/" + id)).json();
  expect(saved.series).toBeNull();
  expect(saved.sourceText).toBe("你好。");
});

test("selects standalone results across pages in click order and confirms a fresh deletion count", async ({
  page,
  request,
}) => {
  const { prefix, book, draft, details } = library(request);
  const parent = await book();
  const first = await draft(" Search 1");
  for (let i = 2; i <= 8; i++) await draft(" Search " + i);
  const last = await draft(" Search 9");
  await draft(" Search excluded", await book(" Source"));
  const origin = "/library?languageCode=zh-CN&q=" + prefix + "&type=series&page=1";
  await page.goto(origin);
  await link(page, parent.title).click();
  await button(page, "Add existing items").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill(prefix + " Search");
  await expect(dialog.getByText("Page 1 of 2")).toBeVisible();
  await expect(dialog.getByRole("checkbox")).toHaveCount(8);
  await dialog.getByRole("checkbox", { name: new RegExp(last.title!) }).check();
  await dialogButton(page, "Next").click();
  await dialog.getByRole("checkbox", { name: new RegExp(first.title!) }).check();
  await expect(dialog.getByText("2 selected")).toBeVisible();
  await dialogButton(page, "Add to Series").click();
  await expect(link(page, "1. " + last.title)).toBeVisible();
  await expect(link(page, "2. " + first.title)).toBeVisible();
  await button(page, "Manage Series").click();
  await draft(" Other", parent);
  const prompts: string[] = [];
  page.on("dialog", async (d) => {
    prompts.push(d.message());
    await d.accept();
  });
  await button(page, "Delete Series").click();
  await expect(page.getByText(/The Series changed/)).toBeVisible();
  expect((await details(parent.id)).chapters).toHaveLength(3);
  await button(page, "Delete Series").click();
  await expect(page).toHaveURL(origin);
  expect(prompts).toHaveLength(2);
  expect(prompts[0]).toContain("2 chapters");
  expect(prompts[1]).toContain("3 chapters");
  expect(prompts[1]).toContain("vocabulary");
  const saved = await (await request.get("/api/v1/items/" + last.id)).json();
  expect(saved.series).toBeNull();
  expect(saved.sourceText).toBe(last.sourceText);
});

test("moves, removes and adds a saved item through management, Library and Editor without replacing its text", async ({
  page,
  request,
}) => {
  const { prefix, book, draft, details } = library(request);
  const source = await book(" Source");
  const target = await book(" Target");
  const item = await draft(" Chapter", source);
  const second = await draft(" Second", source);
  const destination = async (name: string) => {
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("searchbox").fill(prefix);
    await dialog.getByRole("radio", { name, exact: true }).check();
  };
  await page.goto("/series/" + source.id);
  await button(page, "Manage Series").click();
  await button(page, "Manage chapter 1").click();
  await button(page, "Move to Series").click();
  await destination(target.title);
  await expect(page.getByRole("radio", { name: source.title })).toHaveCount(0);
  await dialogButton(page, "Move to Series").click();
  await expect(link(page, "1. " + second.title)).toBeVisible();
  expect((await details(target.id)).chapters[0].itemId).toBe(item.id);
  await page.goto("/library?languageCode=zh-CN&q=" + encodeURIComponent(item.title!));
  const more = button(page, "More actions for " + item.title);
  await more.click();
  await button(page, "Remove from Series").click();
  await dialogButton(page, "Remove from Series").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Chapter 1/ })).toHaveCount(0);
  await more.click();
  await button(page, "Add to Series").click();
  await destination(source.title);
  await dialogButton(page, "Add to Series").click();
  await expect(link(page, source.title + " · Chapter 2")).toBeVisible();
  await link(page, item.title!).click();
  const text = page.getByLabel("Source text", { exact: true });
  await text.fill("新文本。");
  await button(page, "Series options").click();
  await button(page, "Remove from Series").click();
  await dialogButton(page, "Remove from Series").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(text).toHaveValue("新文本。");
  const latest = await (await request.get("/api/v1/items/" + item.id)).json();
  expect(latest.series).toBeNull();
  expect(latest.sourceText).toBe(item.sourceText);
  expect(latest.version).toBe(item.version);
});

test("reorder handles support keyboard and pick-and-place, cancellation, conflicts and lost responses", async ({
  page,
  request,
}) => {
  const { book, draft, details } = library(request);
  const parent = await book();
  const first = await draft(" First", parent);
  const second = await draft(" Second", parent);
  const third = await draft(" Third", parent);
  const writes: string[][] = [];
  const order = "/api/v1/series/" + parent.id + "/order";
  page.on("request", (r) => {
    if (r.url().endsWith(order)) writes.push(r.postDataJSON().orderedItemIds);
  });
  await page.goto("/series/" + parent.id);
  const handles = page.getByRole("button", { name: /^Reorder chapter/ });
  await expect(handles).toHaveCount(0);
  await button(page, "Manage Series").click();
  await expect(handles).toHaveCount(3);
  await handles.first().press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText(/Position 2 of 3/)).toBeVisible();
  await page.keyboard.press("Escape");
  await handles.first().click();
  await handles.first().click();
  await expect(page.getByText("Order unchanged.")).toBeVisible();
  expect(writes).toHaveLength(0);
  await handles.first().press("Space");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const saved = page.getByText("Order saved.", { exact: true });
  await expect(saved).toBeVisible();
  await expect(handles.last()).toBeFocused();
  expect(writes).toEqual([[second.id, third.id, first.id]]);
  await handles.last().click();
  await handles.first().click();
  await expect(link(page, "1. " + first.title)).toBeVisible();
  await expect(handles.first()).toBeFocused();
  await expect(handles.first()).toBeEnabled();
  expect(writes).toHaveLength(2);
  const fourth = await draft(" Fourth", parent);
  await handles.first().click();
  await handles.nth(1).click();
  await expect(page.getByText(/Series changed/)).toBeVisible();
  await expect(link(page, "4. " + fourth.title)).toBeVisible();
  await expect(link(page, "1. " + first.title)).toBeVisible();
  expect(writes).toHaveLength(3);
  await page.route("**" + order, (r) => r.fulfill({ status: 503 }), { times: 1 });
  await handles.first().click();
  await handles.nth(1).click();
  await expect(page.getByText(/Could not confirm the new order/)).toBeVisible();
  await expect(link(page, "1. " + first.title)).toBeVisible();
  await page.route(
    "**" + order,
    async (r) => {
      await r.fetch();
      await r.abort();
    },
    { times: 1 },
  );
  await handles.first().click();
  await handles.nth(1).click();
  await expect(handles.nth(1)).toBeEnabled();
  await expect(link(page, "2. " + first.title)).toBeVisible();
  expect((await details(parent.id)).chapters[1].itemId).toBe(first.id);
  expect(writes).toHaveLength(5);
});

test("drag commits only on a valid drop and blocks conflicting writes while pending", async ({
  page,
  request,
}, info) => {
  const { book, draft, details } = library(request);
  const parent = await book();
  const first = await draft(" First", parent);
  const second = await draft(" Second", parent);
  await page.goto("/series/" + parent.id);
  await button(page, "Manage Series").click();
  const handles = page.getByRole("button", { name: /^Reorder chapter/ });
  await expect(handles).toHaveCount(2);
  const start = (await handles.first().boundingBox())!;
  const end = (await handles.last().boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const touch = info.project.name === "tablet";
  if (touch) await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const move = async (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) => {
    if (touch)
      await cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
    else if (type === "touchStart") {
      await page.mouse.move(x, y);
      await page.mouse.down();
    } else if (type === "touchMove") await page.mouse.move(x, y, { steps: 6 });
    else await page.mouse.up();
  };
  let count = 0;
  const gate = Promise.withResolvers<void>();
  await page.route("**/series/" + parent.id + "/order", async (r) => {
    count++;
    await gate.promise;
    await r.continue();
  });
  await move("touchStart", start.x + 16, start.y + 16);
  await move("touchMove", start.x + 16, 50);
  await move("touchEnd", 0, 0);
  await expect(page.getByText("Order unchanged.")).toBeVisible();
  await move("touchStart", start.x + 16, start.y + 16);
  await move("touchMove", end.x + 16, end.y + 16);
  await expect(page.locator('[data-drop="after"]')).toHaveCount(1);
  expect(count).toBe(0);
  await move("touchEnd", 0, 0);
  try {
    await expect.poll(() => count).toBe(1);
    await expect(button(page, "Delete Series")).toBeDisabled();
    await expect(link(page, "1. " + second.title)).toBeVisible();
  } finally {
    gate.resolve();
  }
  await expect(page.getByText("Order saved.")).toBeVisible();
  expect((await details(parent.id)).chapters.map((c) => c.itemId)).toEqual([second.id, first.id]);
  expect(count).toBe(1);
  if (touch) {
    await move("touchStart", start.x + 16, start.y + 16);
    await move("touchEnd", 0, 0);
    await expect(handles.first()).toHaveAttribute("aria-pressed", "true");
    await move("touchStart", end.x + 16, end.y + 16);
    await move("touchEnd", 0, 0);
    await expect.poll(() => count).toBe(2);
    await expect(link(page, "1. " + first.title)).toBeVisible();
  }
});

test("a second tab cannot overwrite a reorder with a stale chapter removal", async ({
  page,
  request,
  context,
}) => {
  const { book, draft, details } = library(request);
  const parent = await book();
  const first = await draft(" First", parent);
  const last = await draft(" Last", parent);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto("/series/" + parent.id);
    await button(tab, "Manage Series").click();
  }
  await button(other, "Manage chapter 1").click();
  await button(other, "Remove from Series").click();
  const handles = page.getByRole("button", { name: /^Reorder chapter/ });
  await handles.first().press("Space");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Order saved.")).toBeVisible();
  await dialogButton(other, "Remove from Series").click();
  await expect(other.getByRole("alert").filter({ hasText: "Membership changed" })).toBeVisible();
  await other.keyboard.press("Escape");
  await expect(link(other, "1. " + last.title)).toBeVisible();
  expect((await details(parent.id)).chapters.map((c) => c.itemId)).toEqual([last.id, first.id]);
});

test("reconciles an invalid append, preserves selections and confirms ordinary member deletion", async ({
  page,
  request,
}) => {
  const { book, draft, details, prefix } = library(request);
  const parent = await book();
  const destination = await book(" Elsewhere");
  const first = await draft(" A");
  const other = await draft(" B");
  await page.goto("/series/" + parent.id);
  await button(page, "Add existing items").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill(prefix);
  await expect(dialog.getByRole("checkbox")).toHaveCount(2);
  await dialog.getByRole("checkbox", { name: new RegExp(first.title!) }).check();
  await dialog.getByRole("searchbox").fill(other.title!);
  await expect(dialog.getByRole("checkbox")).toHaveCount(1);
  await dialog.getByRole("checkbox").check();
  await expect(dialog.getByText("2 selected")).toBeVisible();
  const conflict = await request.post("/api/v1/series/" + destination.id + "/items", {
    data: { expectedVersion: 1, itemIds: [other.id] },
  });
  expect(conflict.ok()).toBe(true);
  await dialogButton(page, "Add to Series").click();
  await expect(dialog.getByText(/No items added/)).toBeVisible();
  expect((await details(parent.id)).chapters).toHaveLength(0);
  await dialogButton(page, "Deselect " + other.title).click();
  await dialogButton(page, "Add to Series").click();
  await expect(link(page, "1. " + first.title)).toBeVisible();
  await button(page, "Manage Series").click();
  await button(page, "Manage chapter 1").click();
  page.once("dialog", async (d) => {
    expect(d.message()).toContain("chapter 1");
    expect(d.message()).toContain(parent.title);
    expect(d.message()).toContain("vocabulary");
    await d.accept();
  });
  await button(page, "Delete item").click();
  await expect(page.getByText("Empty", { exact: true })).toBeVisible();
  expect((await request.get("/api/v1/items/" + first.id)).status()).toBe(404);
  expect((await details(destination.id)).chapters[0].itemId).toBe(other.id);
});

test("recovers the details page after failed initial and background reads", async ({
  page,
  request,
}) => {
  const { book, draft } = library(request);
  const parent = await book();
  const first = await draft(" One", parent);
  const url = "/series/" + parent.id;
  const failOnce = () =>
    page.route("**/api/v1" + url, (r) => r.fulfill({ status: 503 }), { times: 1 });
  await failOnce();
  await page.goto(url);
  await expect(page.getByText("Empty", { exact: true })).toHaveCount(0);
  await button(page, "Retry").click();
  await expect(link(page, "1. " + first.title)).toBeVisible();
  await failOnce();
  await page
    .getByRole("main")
    .getByRole("button", { name: "Favorite", exact: true })
    .first()
    .click();
  await expect(button(page, "Retry")).toBeVisible();
  await expect(link(page, "1. " + first.title)).toBeVisible();
  await button(page, "Retry").click();
  await expect(button(page, "Retry")).toHaveCount(0);
  await expect(button(page, "Remove from Favorites")).toBeVisible();
});
