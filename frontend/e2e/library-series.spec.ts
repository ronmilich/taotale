import { expect, test, type APIRequestContext } from "@playwright/test";
import type { Item, LibraryPage, SeriesSummary } from "../src/api/client";

async function fixtures(request: APIRequestContext) {
  const prefix = crypto.randomUUID().slice(0, 8);
  const languageCode = "zh-CN";
  async function series(name: string) {
    const response = await request.post("/api/v1/series", {
      data: { title: prefix + name, languageCode },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as SeriesSummary;
  }
  async function chapter(parent: SeriesSummary, name: string, publish = false) {
    const response = await request.post("/api/v1/items", {
      data: {
        title: prefix + name,
        languageCode,
        seriesId: parent.id,
        sourceText: "早上好。",
        difficulty: publish ? "beginner" : "advanced",
      },
    });
    expect(response.status()).toBe(201);
    const item = (await response.json()) as Item;
    if (publish) {
      const api = "/api/v1/items/" + item.id;
      const data = { expectedVersion: item.version };
      const job = await request.post(api + "/audio/generate", {
        data,
        headers: { "Idempotency-Key": crypto.randomUUID() },
      });
      expect(job.status()).toBe(202);
      await expect
        .poll(async () => (await (await request.get(api)).json()).audioStatus, { timeout: 15000 })
        .toBe("READY");
      expect((await request.post(api + "/publish", { data })).ok()).toBe(true);
    }
    return item;
  }
  return { series, chapter, url: "/library?languageCode=zh-CN&q=" + prefix };
}

test("unified cards show status in both views and refresh the parent after a manual change", async ({
  page,
  request,
}) => {
  const { series, chapter, url } = await fixtures(request);
  const empty = await series(" Empty");
  const drafts = await series(" Drafts");
  const mixed = await series(" Book");
  const draft = await chapter(drafts, " Draft");
  await chapter(mixed, " Opening");
  const first = await chapter(mixed, " First", true);
  const second = await chapter(mixed, " Second", true);
  const reads: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "GET" && /\/api\/v1\/(series|items)\//.test(req.url()))
      reads.push(req.url());
  });
  const cards = page.getByRole("article");
  const card = (title: string) =>
    cards.filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  const book = card(mixed.title);
  await page.goto(url);
  await expect(cards).toHaveCount(7);
  for (const view of ["Grid", "List"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    await expect(card(empty.title).getByText("Empty", { exact: true })).toBeVisible();
    await expect(card(drafts.title).getByText("Draft only", { exact: true })).toBeVisible();
    await expect(card(drafts.title).getByText(/%/)).toHaveCount(0);
    await expect(card(draft.title!).getByText("Draft", { exact: true })).toBeVisible();
    await expect(card(draft.title!).getByRole("button", { name: /Reading status/ })).toHaveCount(0);
    await expect(book.getByText("Not started", { exact: true })).toBeVisible();
    await expect(book.getByText("Beginner–Advanced")).toBeVisible();
    await expect(book.getByText("0 of 2 completed · 0%")).toBeVisible();
    await expect(book.getByRole("button", { name: "Start reading" })).toBeVisible();
    await expect(card(second.title!).getByRole("link", { name: /Chapter 3/ })).toHaveAttribute(
      "href",
      "/series/" + mixed.id,
    );
    await expect(
      card(first.title!).getByRole("button", { name: "Reading status: Not started" }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  expect(reads).toEqual([]);
  const complete = async (item: Item) => {
    await card(item.title!).getByRole("button", { name: "Reading status: Not started" }).click();
    await card(item.title!).getByRole("button", { name: "Completed", exact: true }).click();
  };
  await complete(first);
  await expect(book.getByText("1 of 2 completed · 50%")).toBeVisible();
  await expect(book.getByText("In progress", { exact: true })).toBeVisible();
  const origin = page.url();
  await book.getByRole("button", { name: "Continue reading" }).click();
  await expect(page).toHaveURL("/items/" + second.id);
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  await page.getByRole("link", { name: "Back to Library" }).click();
  await expect(page).toHaveURL(origin);
  await complete(second);
  await expect(book.getByText("2 of 2 completed · 100%")).toBeVisible();
  await expect(book.getByText(/1 draft/)).toBeVisible();
  await expect(book.getByRole("button", { name: "Read again" })).toBeVisible();
  await page.getByLabel("Content type", { exact: true }).selectOption("series");
  await expect(cards).toHaveCount(3);
  await page.getByLabel("Reading status", { exact: true }).selectOption("completed");
  await expect(cards).toHaveCount(1);
  await book.getByRole("button", { name: "Favorite", exact: true }).click();
  await page.getByLabel("Favorites only").check();
  await expect(book.getByRole("button", { name: "Remove from Favorites" })).toBeEnabled();
  const filtered = page.url();
  await book.getByRole("link", { name: "Open Series" }).click();
  await expect(page.getByRole("link", { name: /3\. / })).toHaveAttribute(
    "href",
    "/items/" + second.id,
  );
  await page.getByRole("link", { name: "Back to Library" }).click();
  await expect(page).toHaveURL(filtered);
  await page.getByLabel("Content type").selectOption("items");
  await expect(cards).toHaveCount(0);
  await page.getByLabel("Favorites only").uncheck();
  await expect(cards).toHaveCount(2);
  await card(first.title!).getByRole("button", { name: "Reading status: Completed" }).click();
  await card(first.title!).getByRole("button", { name: "Not started", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(card(second.title!)).toBeVisible();
  await card(second.title!)
    .getByRole("button", { name: /More actions/ })
    .click();
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("chapter 3");
    expect(dialog.message()).toContain(mixed.title);
    await dialog.accept();
  });
  const deletion = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" &&
      new URL(response.url()).pathname === "/api/v1/items/" + second.id,
  );
  await card(second.title!).getByRole("button", { name: "Delete article" }).click();
  expect((await deletion).status()).toBe(204);
  await expect(page.getByRole("heading", { name: "No items match your filters" })).toBeVisible();
  expect((await request.get("/api/v1/items/" + second.id)).status()).toBe(404);
});

test("card status stays readable at double size with reduced motion and keyboard focus", async ({
  page,
  request,
}) => {
  const { series, chapter, url } = await fixtures(request);
  const book = await series(" Mixed");
  await chapter(book, " First", true);
  await chapter(book, " Second", true);
  await chapter(book, " Last");
  await series(" Empty");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
  await page.evaluate(() => {
    document.documentElement.style.zoom = "2";
  });
  const status = page.getByRole("button", { name: "Reading status: Not started" }).first();
  await status.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(status).toBeFocused();
  await expect(status).toHaveCSS("outline-style", "solid");
  await status.press("Enter");
  await page.getByRole("button", { name: "Completed", exact: true }).click();
  await expect(
    page
      .getByRole("article")
      .filter({ has: page.getByRole("heading", { name: book.title, exact: true }) })
      .getByText("In progress", { exact: true }),
  ).toBeVisible();
  for (const view of ["Grid", "List"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(5);
    await expect(cards.locator(":is(a,button) :is(a,button,input,select)")).toHaveCount(0);
    const ratios = await cards
      .getByText(/^(Completed|In progress|Not started|Draft|Empty)$/)
      .evaluateAll((labels) => {
        function luminance(rgb: string) {
          const channels = rgb.match(/\d+/g)!.map((v) => {
            const c = Number(v) / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
          return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
        }
        return labels
          .filter((label) => label.getClientRects().length)
          .map((label) => {
            let surface = label;
            while (getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)")
              surface = surface.parentElement!;
            const a = luminance(getComputedStyle(label).color);
            const b = luminance(getComputedStyle(surface).backgroundColor);
            return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          });
      });
    expect(ratios).toHaveLength(5);
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
  }
});

test("playing a suggested chapter updates both cards on return", async ({ page, request }) => {
  const { series, chapter, url } = await fixtures(request);
  const parent = await series(" Book");
  const child = await chapter(parent, " First", true);
  await page.goto(url);
  await page.getByRole("button", { name: "Start reading" }).click();
  await expect(page).toHaveURL("/items/" + child.id);
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled();
  await expect(page.getByRole("button", { name: "Reading status: Not started" })).toBeVisible();
  await play.click();
  await expect(page.getByRole("button", { name: "Reading status: Completed" })).toBeVisible();
  await page.getByRole("link", { name: "Back to Library" }).click();
  const cards = page.getByRole("article");
  await expect(cards.getByRole("button", { name: "Reading status: Completed" })).toBeVisible();
  await expect(cards.getByText("1 of 1 completed · 100%")).toBeVisible();
  await cards.getByRole("button", { name: "Read again" }).click();
  await expect(page).toHaveURL("/items/" + child.id);
  await expect(play).toBeEnabled();
});

test("unavailable audio keeps published status and never claims a complete duration", async ({
  page,
  request,
}) => {
  const { series, chapter, url } = await fixtures(request);
  const parent = await series(" Listening");
  const child = await chapter(parent, " Silent", true);
  await page.route("**/api/v1/library?*", async (route) => {
    const response = await route.fetch();
    const data = (await response.json()) as LibraryPage;
    for (const entry of data.entries) {
      if (entry.kind === "item") {
        entry.item.durationMs = null;
        entry.item.audioAssetId = null;
      } else {
        entry.series.durationIncomplete = true;
        entry.series.totalDurationMs = 0;
      }
    }
    await route.fulfill({ response, json: data });
  });
  await page.goto(url);
  const cards = page.getByRole("article");
  await expect(cards.getByText("Audio unavailable", { exact: true })).toHaveCount(2);
  await expect(cards.getByText("0:00", { exact: true })).toHaveCount(0);
  const item = cards.filter({ has: page.getByRole("heading", { name: child.title! }) });
  await item.getByRole("button", { name: "Reading status: Not started" }).click();
  await item.getByRole("button", { name: "Completed", exact: true }).click();
  await expect(cards.getByText("1 of 1 completed · 100%")).toBeVisible();
  await expect(cards.getByRole("button", { name: "Read again" })).toBeVisible();
});

test("checks a stale shortcut and keeps safe results on refresh failure", async ({
  page,
  request,
}) => {
  const { series, chapter, url } = await fixtures(request);
  const parent = await series(" Book");
  const child = await chapter(parent, " First", true);
  await page.goto(url + "&type=series");
  const start = page.getByRole("button", { name: "Start reading" });
  await expect(start).toBeVisible();
  const result = await request.put("/api/v1/items/" + child.id + "/series", {
    data: {
      expectedSeriesId: parent.id,
      expectedSourceVersion: 2,
      seriesId: null,
      expectedDestinationVersion: null,
    },
  });
  expect(result.ok()).toBe(true);
  await start.click();
  await expect(page.getByText("Empty", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/library\?/);
  await page.route("**/api/v1/library?*", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.getByRole("button", { name: "Favorite", exact: true }).click();
  await expect(page.getByText(/Could not refresh the Library/)).toBeVisible();
  await expect(page.getByRole("heading", { name: parent.title })).toBeVisible();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByText(/Could not refresh the Library/)).toHaveCount(0);
});
