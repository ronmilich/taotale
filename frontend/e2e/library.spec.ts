import { expect, test } from "@playwright/test";
import type { Item, LibraryPage } from "../src/api/client";

test("lists seeded drafts using one list request per page and clamps an out-of-range page", async ({
  page,
  request,
}) => {
  for (let number = 1; number <= 10; number++) {
    const response = await request.post("/api/v1/items", {
      data: {
        languageCode: "ko-KR",
        title: `Korean draft ${number}`,
        description: "Library description",
        difficulty: "beginner",
      },
    });
    expect(response.status()).toBe(201);
  }
  const calls: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/library" || url.pathname.startsWith("/api/v1/items"))
      calls.push(url.pathname + url.search);
  });
  const read = page.waitForResponse((response) => response.url().includes("/api/v1/library?"));
  await page.goto("/library?languageCode=ko-KR&page=1");
  const first = (await (await read).json()) as LibraryPage;
  const cards = first.entries.map((entry) => (entry.kind === "item" ? entry.item : entry.series));
  expect(first.total).toBeGreaterThanOrEqual(10);
  expect(cards.every((item) => item.languageCode === "ko-KR")).toBe(true);
  const articles = page.getByRole("article");
  await expect(articles).toHaveCount(8);
  await expect(page.getByLabel("Reading language")).toHaveValue("ko-KR");
  await expect(articles.first().getByRole("heading")).toHaveText(
    cards[0].title || "Untitled draft",
  );
  const draft = cards.find((item) => "status" in item && item.status === "draft");
  expect(draft).toBeDefined();
  const draftTitle = page
    .getByRole("heading", { level: 2 })
    .locator(`a[href="/create?draftId=${draft!.id}"]`);
  await expect(draftTitle).toHaveAccessibleName(draft!.title?.trim() || "Untitled draft");
  expect(calls).toEqual(["/api/v1/library?languageCode=ko-KR&page=1&pageSize=8"]);

  let release!: () => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/v1/library?*page=2&*",
    async (route) => {
      await paused;
      await route.continue();
    },
    { times: 1 },
  );
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2$/);
  await expect(page.getByText("Refreshing library…")).toBeVisible();
  await expect(articles.first().getByRole("heading")).toHaveText(
    cards[0].title || "Untitled draft",
  );
  release();
  await expect(page.getByText(/^Page 2 of /)).toBeVisible();
  expect(calls).toEqual([
    "/api/v1/library?languageCode=ko-KR&page=1&pageSize=8",
    "/api/v1/library?languageCode=ko-KR&page=2&pageSize=8",
  ]);

  await page.goBack();
  await draftTitle.click();
  await expect(page.getByRole("heading", { name: "Edit draft" })).toBeVisible();

  await page.goto("/library?languageCode=ko-KR&page=999");
  await expect(page).not.toHaveURL(/page=999$/);
  await expect(articles.first()).toBeVisible();
});

test("shows recoverable Library errors and opens published titles in both views", async ({
  page,
  request,
}) => {
  const response = await request.post("/api/v1/items", {
    data: {
      languageCode: "ko-KR",
      title: "Published fixture",
      sourceText: "원문.",
      difficulty: "advanced",
    },
  });
  expect(response.status()).toBe(201);
  const item = (await response.json()) as Item;
  const published: Item = {
    ...item,
    status: "published",
    description: "An extended introduction to the history of tea and its place in daily life. "
      .repeat(4)
      .trim(),
    readingStatus: "new",
    publishedAt: item.createdAt,
  };
  let lists = 0;
  await page.route("**/api/v1/library?*", (route) => {
    lists++;
    if (lists === 1)
      return route.fulfill({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE" } } });
    const language = new URL(route.request().url()).searchParams.get("languageCode");
    const items = language === "ko-KR" ? [published] : [];
    return route.fulfill({
      json: {
        entries: items.map((item) => ({ kind: "item", item })),
        total: items.length,
        page: 1,
        pageSize: 8,
      },
    });
  });
  await page.route(`**/api/v1/items/${item.id}`, (route) => route.fulfill({ json: published }));
  await page.goto("/library?languageCode=zh-CN");
  await expect(page.getByRole("alert")).toContainText("Could not load the Library");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(
    page.getByRole("heading", { name: "No saved articles in this language" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Create New Item" })).toHaveAttribute(
    "href",
    "/create",
  );
  await page.getByLabel("Reading language").selectOption("ko-KR");
  const card = page.getByRole("article");
  await expect(card.getByRole("img", { name: "Not started" })).toBeVisible();
  await expect(card.getByText("Published", { exact: true })).toHaveCount(0);
  const description = card.getByTitle(published.description!);
  for (const view of ["List", "Grid"]) {
    await page.getByRole("button", { name: view, exact: true }).click();
    await expect(description).toHaveText(published.description!);
    await expect(description).toHaveCSS("text-overflow", "ellipsis");
    await expect(description).toHaveCSS("white-space", "nowrap");
    expect(await description.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(page.getByText("Details", { exact: true })).toHaveCount(0);
  }
  const read = card.getByRole("link", { name: "Read in Reader" });
  await expect(read).toHaveText("");
  await expect(read).toHaveAttribute("title", "Read in Reader");
  const readerURL = `/items/${item.id}`;
  const title = card.getByRole("heading", { name: "Published fixture" }).getByRole("link");
  await expect(card.getByRole("link", { name: "Read in Reader" })).toHaveAttribute(
    "href",
    readerURL,
  );
  await title.click();
  await expect(page).toHaveURL(readerURL);
  await expect(page.getByRole("heading", { name: "Published fixture" })).toBeVisible();
  await expect(page.getByText("원문.", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Back to Library" }).click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await title.press("Enter");
  await expect(page).toHaveURL(readerURL);
});

test("creates, assigns, renames, recolors and deletes a topic shared across languages", async ({
  page,
  request,
}) => {
  const name = `Tea ${crypto.randomUUID().slice(0, 8)}`;
  let topicReads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname === "/api/v1/topics") {
      topicReads++;
    }
  });
  await page.goto("/create");
  await page.getByLabel("Item language").selectOption("zh-CN");
  await page.getByLabel("Title").fill(`${name} Chinese`);
  await page.getByRole("button", { name: "Create topic", exact: true }).click();
  await page.getByLabel("Topic name").fill(name);
  await page.getByRole("radio", { name: "Sage" }).check();
  await page.getByRole("button", { name: "Save topic" }).click();
  const topic = page.getByRole("checkbox", { name, exact: true });
  await expect(topic).toBeChecked();
  const chip = page.getByText(name, { exact: true });
  const sage = test.info().project.name === "tablet" ? "rgb(41, 76, 63)" : "rgb(225, 240, 233)";
  await expect(chip).toHaveCSS("background-color", sage);
  await topic.uncheck();
  await expect(chip).toHaveCSS("background-color", sage);
  await topic.check();
  await page.getByRole("button", { name: "Save Draft", exact: true }).click();
  await expect(page).toHaveURL(/draftId=/);
  const chineseID = new URL(page.url()).searchParams.get("draftId");

  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Vocabulary", exact: true }).click();
  await page.getByRole("button", { name: "Topics", exact: true }).click();
  await expect(page.getByRole("checkbox", { name, exact: true })).toBeVisible();
  expect(topicReads).toBe(1);

  await page.goto("/create");
  await page.getByLabel("Item language").selectOption("ko-KR");
  await page.getByLabel("Title").fill(`${name} Korean`);
  await page.getByRole("checkbox", { name, exact: true }).check();
  await page.getByRole("button", { name: "Save Draft", exact: true }).click();
  await expect(page).toHaveURL(/draftId=/);
  const koreanID = new URL(page.url()).searchParams.get("draftId");
  const chinese = (await (await request.get(`/api/v1/items/${chineseID}`)).json()) as Item;
  const korean = (await (await request.get(`/api/v1/items/${koreanID}`)).json()) as Item;
  expect(chinese.topicIds).toHaveLength(1);
  expect(korean.topicIds).toEqual(chinese.topicIds);

  await page.goto(`/library?languageCode=ko-KR&q=${encodeURIComponent(name)}`);
  await expect(page.getByText("Manage topics", { exact: true })).toHaveCount(0);
  const endpoint = `/api/v1/topics/${chinese.topicIds[0]}`;
  const duplicate = await request.patch(endpoint, { data: { name: "History" } });
  expect(duplicate.status()).toBe(409);
  expect((await duplicate.json()).error.code).toBe("DUPLICATE_TOPIC");
  const renamed = `${name} renamed`;
  const updated = await request.patch(endpoint, { data: { name: renamed, colorPreset: "amber" } });
  expect(updated.ok()).toBe(true);
  await page.reload();
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: `${name} Korean` }) });
  await expect(card.getByText(renamed, { exact: true })).toHaveCSS(
    "background-color",
    test.info().project.name === "tablet" ? "rgb(84, 66, 43)" : "rgb(255, 240, 218)",
  );
  expect((await request.delete(endpoint)).status()).toBe(204);
  await page.reload();
  await expect(card).toBeVisible();
  await expect(card.getByText(renamed, { exact: true })).toHaveCount(0);
  for (const id of [chineseID, koreanID]) {
    const item = (await (await request.get(`/api/v1/items/${id}`)).json()) as Item;
    expect(item.topicIds).toEqual([]);
  }
});

test("combines Library filters and preserves favorite state, ordering and pagination", async ({
  page,
  request,
}) => {
  const prefix = `Filters ${crypto.randomUUID().slice(0, 8)}`;
  const titles = Array.from({ length: 9 }, (_, index) => `${prefix}%_ ${index}`);
  const catalog = await (await request.get("/api/v1/topics")).json();
  const [history, science] = ["history", "science"].map(
    (key) =>
      catalog.items.find((topic: { systemKey: string }) => topic.systemKey === key).id as string,
  );
  for (const [index, title] of [...titles, `${prefix}XY Decoy`].entries()) {
    const response = await request.post("/api/v1/items", {
      data: {
        languageCode: "zh-CN",
        title,
        isFavorite: true,
        topicIds: [index % 2 ? history : science],
      },
    });
    expect(response.status()).toBe(201);
  }
  await page.goto("/library?languageCode=zh-CN&page=1");
  const search = page.getByRole("searchbox", { name: "Search titles" });
  await search.fill(`${prefix}%_`);
  const articles = page.getByRole("article");
  await expect(articles.first().getByRole("heading")).toHaveText(titles[8]);
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  const favorite = articles.nth(1).getByRole("button", { name: "Remove from Favorites" });
  await page.route("**/api/v1/items/*/favorite", (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await favorite.click();
  await expect(articles.nth(1).getByRole("alert")).toContainText("Could not update favorite");
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await favorite.click();
  const add = articles.nth(1).getByRole("button", { name: "Favorite", exact: true });
  await expect(add).toHaveAttribute("aria-pressed", "false");
  await add.click();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  expect(await articles.getByRole("heading").allTextContents()).toEqual(titles.slice(1).reverse());

  await page.getByLabel("Difficulty", { exact: true }).selectOption("unspecified");
  await page.getByLabel("Status", { exact: true }).selectOption("draft");
  const topics = page.getByRole("button", { name: /^Topics(?: \(\d+\))?$/ });
  await topics.click();
  await page.getByRole("checkbox", { name: "History", exact: true }).check();
  await page.getByRole("checkbox", { name: "Science", exact: true }).check();
  await expect(topics).toHaveText("Topics (2)");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Topics", exact: true })).toBeHidden();
  await page.getByRole("checkbox", { name: "Favorites only" }).check();
  const sort = page.getByLabel("Sort", { exact: true });
  await sort.selectOption("title_asc");
  await expect(articles.first().getByRole("heading")).toHaveText(titles[0]);
  await page.goBack();
  await expect(sort).toHaveValue("");
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(articles.getByRole("heading")).toHaveText(titles[0]);
  const view = page.getByRole("group", { name: "Library view" });
  const list = view.getByRole("button", { name: "List" });
  const grid = view.getByRole("button", { name: "Grid" });
  const filteredPage = page.url();
  let listRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/library") listRequests++;
  });
  await expect(grid).toHaveAttribute("aria-pressed", "true");
  await list.click();
  await expect(list).toHaveAttribute("aria-pressed", "true");
  await expect(articles.getByRole("heading")).toHaveText(titles[0]);
  await expect(page).toHaveURL(filteredPage);
  await grid.click();
  await expect(grid).toHaveAttribute("aria-pressed", "true");
  await list.click();
  await expect(list).toHaveAttribute("aria-pressed", "true");
  expect(listRequests).toBe(0);
  await articles.getByRole("button", { name: "Remove from Favorites" }).click();
  await expect(page).toHaveURL(/page=1$/);
  await expect(articles).toHaveCount(8);
  expect(await articles.getByRole("heading").allTextContents()).toEqual(titles.slice(1).reverse());
  await page.reload();
  await expect(articles).toHaveCount(8);
  await expect(list).toHaveAttribute("aria-pressed", "true");
  const active = page.getByRole("group", { name: "Active filters" });
  const scienceChip = active.getByRole("button", { name: "Remove filter Science" });
  const originalScienceChip = await scienceChip.elementHandle();
  await active.getByRole("button", { name: "Remove filter History" }).click();
  await expect(active.getByRole("button", { name: "Remove filter History" })).toHaveCount(0);
  await expect(topics).toHaveText("Topics (1)");
  expect(
    await scienceChip.evaluate((button, original) => button === original, originalScienceChip),
  ).toBe(true);
  await scienceChip.click();
  await expect(scienceChip).toHaveCount(0);
  await expect(topics).toHaveText("Topics");
  await page.getByLabel("Status", { exact: true }).selectOption("published");
  await expect(page.getByRole("heading", { name: "No items match your filters" })).toBeVisible();
  await active.getByRole("button", { name: "Clear all" }).click();
  await expect(active).toHaveCount(0);
  await expect(page).toHaveURL(/\/library\?languageCode=zh-CN&page=1$/);
});
