import { expect, test, type Page } from "@playwright/test";

const api = "/api/v1";
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const reveal = (page: Page) => button(page, "Reveal answer");
const good = (page: Page) => button(page, /^Good/);
const undo = (page: Page) => button(page, "Undo");
const surface = (page: Page) => page.getByRole("region", { name: "Practice session" });

// Single-owner fixtures. Use a fresh disposable database and --workers=1.
async function practice(
  page: Page,
  count: number,
  direction = "Recognition",
  languageCode = "zh-CN",
) {
  const key = crypto.randomUUID().slice(0, 8);
  const name = "Cards " + key;
  const request = page.request;
  const topic = (
    await (await request.post(api + "/topics", { data: { name, colorPreset: "iris" } })).json()
  ).id;
  const entries = Array.from({ length: count }, (_, i) => ({
    word: (languageCode === "zh-CN" ? "练习" : "연습") + key + i,
    meaning: "Practice " + key + i,
    reading: i === 0 ? (languageCode === "zh-CN" ? "liànxí" : "연습") : undefined,
  }));
  const saved = await request.post(api + "/import/vocabulary/confirm", {
    headers: { "Idempotency-Key": crypto.randomUUID() },
    data: {
      languageCode,
      reviewedCount: count,
      topicIds: [topic],
      appendToExisting: false,
      rows: entries.map((entry, rowId) => ({ rowId, entry, expectedAction: "CREATE" })),
    },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  const ids: string[] = [];
  for (const entry of entries) {
    const lookup = await request.get(api + "/vocabulary/lookup", {
      params: { languageCode, word: entry.word },
    });
    ids.push((await lookup.json()).entry.id);
  }
  await page.goto("/practice");
  if (languageCode !== "zh-CN")
    await page.getByLabel("Reading language").selectOption(languageCode);
  await button(page, "Custom Practice").click();
  await button(page, "Topics").click();
  await page.getByRole("checkbox", { name }).check();
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: new RegExp("^" + direction) }).check();
  await expect(page.getByText(new RegExp(count + "Matching entries"))).toBeVisible();
  await button(page, "Start Custom Practice").click();
  await expect(reveal(page)).toBeEnabled();
  return {
    entries,
    ids,
    url: page.url(),
    async cleanup() {
      for (const id of ids) await request.delete(api + "/vocabulary/" + id);
      await request.delete(api + "/topics/" + topic);
    },
  };
}

test("guards shortcuts, recovers a lost rating, corrects the final answer and closes Undo on Back", async ({
  page,
}) => {
  const {
    entries: [entry],
    url,
    cleanup,
  } = await practice(page, 1, "Active Recall");
  try {
    await page.reload();
    await expect(page.getByRole("heading", { name: entry.meaning })).toBeVisible();
    await expect(page.getByText(entry.word)).toHaveCount(0);
    await expect(page.getByText(entry.reading!)).toHaveCount(0);
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await expect(surface(page)).toBeFocused();
    await surface(page).dispatchEvent("keydown", { key: " ", repeat: true });
    await surface(page).dispatchEvent("keydown", { key: " ", isComposing: true });
    await page.getByRole("heading").evaluate((el) => window.getSelection()?.selectAllChildren(el));
    await page.keyboard.press("Space");
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await surface(page).evaluate((el) => {
      const input = document.createElement("input");
      el.append(input);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      input.remove();
    });
    await page.keyboard.press("3");
    await expect(reveal(page)).toBeEnabled();
    await button(page, "End Session").click();
    await page.keyboard.press("2");
    await button(page, "Continue Practice").click();
    const revealGate = Promise.withResolvers<void>();
    await page.route(
      "**/sessions/*/reveal",
      async (route) => {
        await revealGate.promise;
        await route.continue();
      },
      { times: 1 },
    );
    await page.keyboard.press("Space");
    await expect(page.getByText(entry.word)).toBeVisible();
    await expect(good(page)).toBeDisabled();
    revealGate.resolve();
    await expect(good(page)).toBeEnabled();
    await expect(page.getByText(entry.reading!)).toBeVisible();
    await page.reload();
    await expect(good(page)).toBeEnabled();
    await page.keyboard.press("Space");
    await expect(good(page)).toBeEnabled();
    await page.route(
      "**/sessions/*/rate",
      (route) =>
        route.fulfill({
          status: 409,
          json: { error: { code: "CLOCK_ROLLBACK", message: "Check clock." } },
        }),
      { times: 1 },
    );
    await page.keyboard.press("3");
    await expect(page.getByText(/change was not saved/)).toBeVisible();
    await expect(page.getByText(entry.word)).toBeVisible();
    const gate = Promise.withResolvers<void>();
    let writes = 0;
    await page.route(
      "**/sessions/*/rate",
      async (route) => {
        writes++;
        expect((await route.fetch()).ok()).toBeTruthy();
        await gate.promise;
        await route.abort();
      },
      { times: 1 },
    );
    await button(page, "Retry rating").click();
    await page.keyboard.press("4");
    await expect(good(page)).toBeDisabled();
    await expect(button(page, "End Session")).toBeDisabled();
    gate.resolve();
    await expect(button(page, "Retry rating")).toBeVisible();
    expect(writes).toBe(1);
    const pending = await page.evaluate(() => sessionStorage.getItem("taotale.practice.pending"));
    expect(pending).not.toContain(entry.word);
    expect(pending).toContain("GOOD");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Completed" })).toBeVisible();
    await expect(page.getByText("Total rated attempts 1", { exact: false })).toBeVisible();
    await expect(undo(page)).toBeEnabled();
    await page.reload();
    await expect(undo(page)).toBeEnabled();
    await page.keyboard.press("u");
    await expect(good(page)).toBeEnabled();
    await page.keyboard.press("1");
    await expect(page.getByText(/Active Recall · Unresolved/)).toBeVisible();
    await expect(page.getByText("First-attempt success").locator("..")).toContainText("0% 0 of 1");
    await page.goBack();
    await expect(page).toHaveURL(/\/practice$/);
    await page.goto(url);
    await expect(page.getByText(/Unresolved/)).toBeVisible();
    await expect(undo(page)).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("retries the same uncommitted intent, preserves retry spacing and restores a revealed attempt", async ({
  page,
}) => {
  const { cleanup } = await practice(page, 2);
  try {
    const first = await page.getByRole("heading").innerText();
    await reveal(page).focus();
    await page.keyboard.press("Space");
    await expect(good(page)).toBeEnabled();
    const requests: string[] = [];
    await page.route("**/sessions/*/rate", (route) => {
      requests.push(route.request().headers()["idempotency-key"] + route.request().postData());
      return requests.length === 1 ? route.abort() : route.continue();
    });
    await button(page, /^Again/).dblclick({ force: true });
    await expect(button(page, "Retry rating")).toBeEnabled();
    await page.reload();
    await button(page, "Retry rating").click();
    await expect(undo(page)).toBeEnabled();
    expect(requests[1]).toBe(requests[0]);
    await expect(page.getByText(/1 of 2 initial cards rated · 1 pending retry/)).toBeVisible();
    await page.reload();
    await undo(page).click();
    await expect(good(page)).toBeEnabled();
    await expect(page.getByRole("heading")).toHaveText(first);
    await page.keyboard.press("1");
    await expect(reveal(page)).toBeEnabled();
    await page.keyboard.press("Space");
    await expect(good(page)).toBeEnabled();
    await expect(undo(page)).toHaveCount(0);
    await page.keyboard.press("4");
    await expect(page.getByText("Retry 1")).toBeVisible();
    await expect(page.getByRole("heading")).toHaveText(first);
    await reveal(page).click();
    await expect(good(page)).toBeEnabled();
    await page.goBack();
    await button(page, "Save & Exit").click();
    await button(page, "Resume").click();
    await expect(good(page)).toBeEnabled();
    await page.keyboard.press("2");
    await expect(page.getByText(/Recognition · Recovered/)).toBeVisible();
    await expect(page.getByText("Short-term recovery").locator("..")).toContainText("100% 1 of 1");
    await expect(page.getByText(/Total rated attempts 3 · Retries 1/)).toBeVisible();
    await page.route(
      "**/sessions/*/close-results",
      async (route) => {
        expect((await route.fetch()).ok()).toBe(true);
        await route.abort();
      },
      { times: 1 },
    );
    await button(page, "Custom Practice").click();
    await button(page, "Check status").click();
    await expect(page.getByLabel("Minimum previous failures")).toHaveValue("");
    await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("LEARNING");
    await page.goBack();
    await expect(page.getByText(/Recognition · Recovered/)).toBeVisible();
    await expect(undo(page)).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("fences a lost request on takeover, drops stale content and shows partial results", async ({
  page,
  context,
}) => {
  const { entries, ids, url, cleanup } = await practice(page, 4, "Recognition", "ko-KR");
  try {
    await reveal(page).click();
    await page.route("**/sessions/*/rate", (route) => route.abort(), { times: 1 });
    await good(page).click();
    await expect(button(page, "Retry rating")).toBeVisible();
    const other = await context.newPage();
    await other.goto(url);
    other.once("dialog", (dialog) => dialog.accept());
    await button(other, "Take control").click();
    await expect(good(other)).toBeEnabled();
    await button(page, "Check status").click();
    await expect(button(page, "Take control")).toBeVisible();
    await expect(good(page)).toHaveCount(0);
    await good(other).click();
    await reveal(other).click();
    await expect(good(other)).toBeEnabled();
    const word = await other.getByRole("heading").innerText();
    const id = ids[entries.findIndex((entry) => entry.word === word)];
    expect((await page.request.delete(api + "/vocabulary/" + id)).ok()).toBe(true);
    await good(other).click();
    await expect(other.getByText(/Vocabulary changed. Excluded initial cards 1/)).toBeVisible();
    await expect(other.getByText(word)).toHaveCount(0);
    await expect(other.getByText(/1 of 4 initial cards rated/)).toBeVisible();
    await button(other, "End Session").click();
    await button(other, "End Session & View Results").click();
    await expect(other.getByRole("heading", { name: "Ended early" })).toBeVisible();
    await expect(other.getByText(/Untested 2 · Excluded initial cards 1/)).toBeVisible();
    await expect(other.getByText("First-attempt success").locator("..")).toContainText(
      "100% 1 of 1",
    );
    await expect(undo(other)).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("expands Mixed historical cards after deletion and keeps ratings usable at 200% zoom", async ({
  page,
}, info) => {
  const { entries, ids, cleanup } = await practice(page, 3, "Mixed", "ko-KR");
  try {
    await page.evaluate(() => (document.documentElement.style.zoom = "2"));
    const fits = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    for (let i = 0; i < 6; i++) {
      await reveal(page).click();
      await expect(good(page)).toBeEnabled();
      if (i === 0) {
        await fits();
        await page.screenshot({ path: info.outputPath("flashcard-200.png"), fullPage: true });
      }
      await page.keyboard.press("2");
    }
    await expect(page.getByText("Difficult cards (6)")).toBeVisible();
    await page.request.delete(api + "/vocabulary/" + ids[0]);
    await page.reload();
    await page.evaluate(() => (document.documentElement.style.zoom = "2"));
    const list = page.getByRole("region", { name: "Difficult cards" });
    await expect(list.getByRole("listitem")).toHaveCount(5);
    await page.route("**/results?*", (route) => route.abort(), { times: 1 });
    await button(page, "Show all").click();
    await button(page, "Retry remaining cards").click();
    await expect(list.getByRole("listitem")).toHaveCount(6);
    await expect(list.getByText(entries[0].word, { exact: true })).toHaveCount(2);
    await expect(list.getByText("Recognition · Initially Hard")).toHaveCount(3);
    await expect(list.getByText("Active Recall · Initially Hard")).toHaveCount(3);
    await expect(page.getByText("Short-term recovery").locator("..")).toContainText("N/A 0 of 0");
    await fits();
    await page.evaluate(() => (document.documentElement.style.zoom = "1"));
    await button(page, "Show fewer").click();
    await expect(list.getByRole("listitem")).toHaveCount(5);
    await page.screenshot({ path: info.outputPath("results.png"), fullPage: true });
  } finally {
    await cleanup();
  }
});

test("continues into a new Daily session and cannot reopen previous results", async ({ page }) => {
  const { url, cleanup } = await practice(page, 1);
  const extra = await page.request.post(api + "/vocabulary", {
    data: { word: "学习" + crypto.randomUUID(), meaning: "learn", languageCode: "zh-CN" },
  });
  const { id } = await extra.json();
  try {
    await reveal(page).click();
    await good(page).click();
    await expect(undo(page)).toBeEnabled();
    await button(page, "Continue Daily Review").click();
    await expect(page).not.toHaveURL(url);
    await expect(page.getByText(/Mandarin Chinese · Daily Review/)).toBeVisible();
    await button(page, "End Session").click();
    await button(page, "End Session & View Results").click();
    await expect(page.getByRole("heading", { name: "Ended early" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(url);
    await expect(page.getByText("First-attempt success")).toBeVisible();
    await expect(undo(page)).toHaveCount(0);
  } finally {
    await page.request.delete(api + "/vocabulary/" + id);
    await cleanup();
  }
});
