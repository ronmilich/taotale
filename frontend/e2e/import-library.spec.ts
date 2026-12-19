import { expect, test, type Page } from "@playwright/test";

const endpoint = "/api/v1/import/library";
const source = (page: Page) => page.getByLabel("Items & Series JSON");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const submit = (page: Page) => button(page, "Import").click();

test("imports a UTF-8 document and appends standalone drafts to an existing Series in selection order", async ({
  page,
  request,
}) => {
  const id = crypto.randomUUID().slice(0, 8);
  const languageCode = "zh-CN";
  const parent = await (
    await request.post("/api/v1/series", { data: { languageCode, title: id + " Existing" } })
  ).json();
  const body = JSON.stringify({
    items: ["First", "Second"].map((title) => ({
      languageCode,
      title: id + " " + title,
      text: "  你好。\r\n𠀀 ",
      topics: [id, id.toUpperCase()],
    })),
    series: [
      { languageCode: "ko-KR", title: id + " Empty", items: [] },
      {
        title: id + " Imported",
        languageCode,
        items: [
          { title: "B", text: "二" },
          { title: "A", text: "一" },
        ],
      },
    ],
  });
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(new URL(r.url()).pathname);
  });
  await page.goto("/import");
  await page.getByRole("link", { name: "Items & Series" }).click();
  await page.getByLabel("Upload JSON file").evaluate((input: HTMLInputElement, text) => {
    const files = new DataTransfer();
    files.items.add(new File([text], "stories.json", { type: "application/json" }));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, body);
  await expect(source(page)).toHaveValue(body);
  await submit(page);
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeFocused();
  expect(await page.locator("dd").allTextContents()).toEqual(["2", "2", "2", "1"]);
  expect(writes).toEqual([endpoint]);
  await page.getByRole("link", { name: "Open Library" }).click();
  await expect(page.getByRole("link", { name: id + " Imported" })).toBeVisible();
  const found = await (await request.get("/api/v1/items?languageCode=zh-CN&q=" + id)).json();
  expect(found.total).toBe(2);
  for (const item of found.items) {
    expect(item).toMatchObject({
      sourceText: "  你好。\r\n𠀀 ",
      status: "draft",
      series: null,
      readingStatus: null,
      audioAssetId: null,
    });
    expect(item.topicIds).toHaveLength(1);
  }
  await page.getByRole("link", { name: id + " Imported" }).click();
  await expect(page.getByRole("link", { name: "1. B", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "2. A", exact: true })).toBeVisible();
  await page.goto("/series/" + parent.id);
  await button(page, "Add existing items").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill(id);
  for (const title of ["Second", "First"])
    await dialog.getByRole("checkbox", { name: new RegExp(id + " " + title) }).check();
  await button(page, "Add to Series").click();
  await expect(page.getByRole("link", { name: "1. " + id + " Second" })).toBeVisible();
  await expect(page.getByRole("link", { name: "2. " + id + " First" })).toBeVisible();
});

test("drops a series-only file and counts its chapters without a top-level items list", async ({
  page,
}) => {
  await page.goto("/import?category=library");
  const body = JSON.stringify({
    series: [
      { title: crypto.randomUUID(), languageCode: "zh-CN", items: [{ title: "Tea", text: "茶" }] },
    ],
  });
  await source(page).evaluate((input, text) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([text], "series.json", { type: "application/json" }));
    input.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
  }, body);
  await expect(source(page)).toHaveValue(body);
  await submit(page);
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible();
  expect(await page.locator("dd").allTextContents()).toEqual(["0", "1", "1", "0"]);
});

test("keeps invalid JSON and field paths, handles an empty batch and guards category changes", async ({
  page,
}) => {
  await page.goto("/import?category=library");
  await button(page, "JSON guide").click();
  await button(page, "Load example").click();
  const json = source(page);
  expect(JSON.parse(await json.inputValue()).series[0].items).toHaveLength(2);
  await json.fill('{"items":[],"series":[]}');
  await submit(page);
  await expect(page.getByRole("alert")).toContainText("Nothing to import");
  const invalid =
    '{"items":[],"series":[{"title":"Tea","languageCode":"zh-CN","items":[{"title":"A","text":"A","difficulty":"bad"}]}]}';
  await json.fill(invalid);
  await submit(page);
  await expect(page.getByRole("alert")).toContainText("series[0].items[0].difficulty");
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(json).toHaveValue(invalid);
  page.once("dialog", (d) => void d.dismiss());
  await page
    .getByRole("navigation", { name: "Import category" })
    .getByRole("link", { name: "Vocabulary" })
    .click();
  await expect(json).toHaveValue(invalid);
  await json.fill('{"items":false}');
  await submit(page);
  await expect(page.getByRole("alert")).toContainText("items");
  await json.fill("x".repeat(1000001));
  await expect(button(page, "Import")).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("1,000,000");
});

test("recovers a lost commit with identical bytes and key and uses a new key only for deliberate reimport", async ({
  page,
  request,
}) => {
  const title = crypto.randomUUID();
  const body = JSON.stringify(
    { items: [{ languageCode: "ko-KR", title, text: "아침" }], series: null },
    null,
    2,
  );
  const calls: { key: string; body: string | null }[] = [];
  const gate = Promise.withResolvers<void>();
  await page.route("**" + endpoint, async (route) => {
    calls.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postData(),
    });
    if (calls.length !== 1) return route.continue();
    const response = await route.fetch({ maxRetries: 0 });
    expect(response.ok()).toBe(true);
    await gate.promise;
    await route.abort("connectionreset");
  });
  await page.goto("/import?category=library");
  await source(page).fill(body);
  await submit(page);
  await expect(button(page, "Importing…")).toBeDisabled();
  await expect(source(page)).toHaveAttribute("readonly", "");
  gate.resolve();
  await expect(page.getByRole("alert")).toContainText("unknown");
  await expect(page.getByLabel("Upload JSON file")).toBeDisabled();
  await button(page, "Recover import").click();
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
  expect(calls[0].body).toEqual(body);
  const count = async () =>
    (await (await request.get("/api/v1/items?languageCode=ko-KR&q=" + title)).json()).total;
  expect(await count()).toBe(1);
  await button(page, "Import another file").click();
  await source(page).fill(body);
  await submit(page);
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible();
  expect(calls[2].key).not.toEqual(calls[0].key);
  expect(await count()).toBe(2);
});

test("expired uncertain imports require an explicit return to editing", async ({ page }) => {
  let calls = 0;
  await page.route("**" + endpoint, (route) => {
    calls++;
    return route.fulfill({
      status: 409,
      json: { error: { code: "IDEMPOTENCY_KEY_EXPIRED", message: "Expired" } },
    });
  });
  await page.goto("/import?category=library");
  const body = '{"items":[],"series":[{"title":"Tea","languageCode":"zh-CN","items":[]}]}';
  await source(page).fill(body);
  await submit(page);
  await expect(page.getByRole("alert")).toContainText("Recovery expired");
  await expect(button(page, "Recover import")).toHaveCount(0);
  await expect(source(page)).not.toBeEditable();
  page.once("dialog", (d) => void d.accept());
  await button(page, "Return to editing").click();
  await expect(source(page)).toBeEditable();
  await expect(source(page)).toHaveValue(body);
  expect(calls).toBe(1);
});
