import { expect, test, type APIRequestContext } from "@playwright/test";

const api = "/api/v1";
const sessions = api + "/practice/sessions";
async function create(request: APIRequestContext, path: string, data: object) {
  const result = await request.post(api + path, { data });
  expect(result.status(), await result.text()).toBe(201);
  return (await result.json()).id as string;
}

test("Vocabulary links to clean setup and remembers only per-language workflow settings", async ({
  page,
  request,
}) => {
  const word = "练习" + crypto.randomUUID().slice(0, 8);
  const id = await create(request, "/vocabulary", {
    languageCode: "zh-CN",
    status: "ACQUIRED",
    word,
    meaning: "Practice",
  });
  try {
    await page.goto("/vocabulary?languageCode=zh-CN&status=ACQUIRED&q=" + encodeURIComponent(word));
    await page.getByLabel("Select all words on this page").check();
    await page.getByRole("main").getByRole("link", { name: "Practice", exact: true }).click();
    await expect(page).toHaveURL(/\/practice$/);
    const radio = (name: RegExp) => page.getByRole("radio", { name });
    const language = page.getByLabel("Reading language");
    await expect(radio(/^Recognition/)).toBeChecked();
    await expect(radio(/^30$/)).toBeChecked();
    await radio(/^Active Recall/).check();
    await radio(/^10$/).check();
    const preview = page.waitForRequest("**/practice/preview");
    await page.getByRole("button", { name: "Custom Practice", exact: true }).click();
    expect((await preview).postDataJSON()).toEqual({
      workflow: "CUSTOM",
      languageCode: "zh-CN",
      size: "30",
      direction: "RECOGNITION",
      filters: { status: "LEARNING" },
    });
    await expect(page.getByRole("searchbox")).toHaveCount(0);
    await expect(radio(/^Recognition/)).toBeChecked();
    await radio(/^Mixed/).check();
    await radio(/^All$/).check();
    const status = page.getByRole("combobox", { name: "Status" });
    await status.selectOption("ALL");
    const failures = page.getByLabel("Minimum previous failures");
    await failures.fill("0");
    await expect(page.getByRole("alert")).toContainText("positive whole number");
    await expect(page.getByRole("button", { name: "Start Custom Practice" })).toBeDisabled();
    await language.selectOption("ko-KR");
    await expect(radio(/^30$/)).toBeChecked();
    await expect(radio(/^Recognition/)).toBeChecked();
    await expect(failures).toHaveValue("");
    await language.selectOption("zh-CN");
    await expect(radio(/^Mixed/)).toBeChecked();
    await expect(radio(/^All$/)).toBeChecked();
    await expect(status).toHaveValue("LEARNING");
    await status.selectOption("ACQUIRED");
    await failures.fill("3");
    await page.getByRole("button", { name: "Daily Review", exact: true }).click();
    await page.getByRole("button", { name: "Custom Practice", exact: true }).click();
    await expect(failures).toHaveValue("");
    await expect(status).toHaveValue("LEARNING");
    await expect(radio(/^Mixed/)).toBeChecked();
    await page.reload();
    await expect(radio(/^10$/)).toBeChecked();
    await expect(radio(/^Active Recall/)).toBeChecked();
    await page.getByRole("button", { name: "Custom Practice", exact: true }).click();
    await expect(radio(/^All$/)).toBeChecked();
    await expect(page.getByText("Matching entries", { exact: false })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  } finally {
    await request.delete(api + "/vocabulary/" + id);
  }
});

test("distinguishes missing vocabulary from an empty Daily queue", async ({ page }) => {
  await page.route("**/practice/summary?*", (route) =>
    route.fulfill({
      json: {
        usableEntries: route.request().url().includes("ACTIVE_RECALL") ? 3 : 0,
        dueCards: 0,
        eligibleNewCards: 0,
        remainingAllowance: 10,
        unfinishedSession: null,
      },
    }),
  );
  await page.goto("/practice");
  const start = page.getByRole("button", { name: "Start Daily Review" });
  await expect(page.getByText(/No usable vocabulary/)).toBeVisible();
  await expect(start).toBeDisabled();
  await page.getByRole("radio", { name: /^Recognition/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText(/No eligible reviews/)).toBeVisible();
  await expect(start).toBeDisabled();
});

test("retries failed reads and discards an outdated Custom preview", async ({ page }) => {
  await page.route("**/practice/summary?*", (route) => route.abort(), { times: 1 });
  await page.goto("/library");
  await page.getByRole("link", { name: "Practice", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Could not load the practice summary");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText(/^\d+Due cards$/)).toBeVisible();
  await page.route("**/practice/preview", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Custom Practice", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Could not load the preview");
  const slow = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  await page.route(
    "**/practice/preview",
    async (route) => {
      await slow.promise;
      await route.fulfill({
        json: { matchingEntries: 987, eligibleCards: 987, plannedInitialSize: 30 },
      });
      finished.resolve();
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Loading preview…")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Custom Practice" })).toBeDisabled();
  await page.getByLabel("Minimum previous failures").fill("999999");
  await expect(page.getByText(/0Eligible cards/)).toBeVisible();
  slow.resolve();
  await finished.promise;
  await expect(page.getByRole("button", { name: "Start Custom Practice" })).toBeDisabled();
  await expect(page.getByText(/987Matching/)).toHaveCount(0);
});

test("starts from a revalidated selection, resumes across languages and permanently ends", async ({
  page,
  request,
  context,
}) => {
  const key = crypto.randomUUID().slice(0, 8);
  const languageCode = "zh-CN";
  const name = "Topic " + key;
  const title = "Story " + key;
  const topic = await create(request, "/topics", { name, colorPreset: "iris" });
  const item = await create(request, "/items", { title, sourceText: "练习", languageCode });
  const data = {
    languageCode,
    word: "练习" + key,
    meaning: "Practice",
    topicIds: [topic],
    itemId: item,
  };
  let id = await create(request, "/vocabulary", data);
  try {
    await page.goto("/practice");
    const custom = page.getByRole("button", { name: "Custom Practice", exact: true });
    await custom.click();
    await page.getByRole("button", { name: "Topics" }).click();
    await page.getByRole("checkbox", { name }).check();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Library items" }).click();
    await page.getByRole("checkbox", { name: title }).check();
    await page.keyboard.press("Escape");
    await page.getByRole("radio", { name: /^Mixed/ }).check();
    await expect(page.getByText(/1Matching entries/)).toBeVisible();
    await expect(page.getByText(/2Eligible cards/)).toBeVisible();
    await expect(page.getByText(/2Cards in session/)).toBeVisible();
    const start = page.getByRole("button", { name: "Start Custom Practice" });
    const threshold = page.getByLabel("Minimum previous failures");
    const preview = page.waitForRequest("**/practice/preview");
    await threshold.fill("1");
    expect((await preview).postDataJSON().filters).toEqual({
      status: "LEARNING",
      topicIds: [topic],
      libraryItemIds: [item],
      minimumPreviousFailures: 1,
    });
    await expect(page.getByText(/No cards match these filters/)).toBeVisible();
    await expect(start).toBeDisabled();
    await threshold.clear();
    await expect(start).toBeEnabled();
    expect((await request.delete(api + "/vocabulary/" + id)).ok()).toBe(true);
    await start.click();
    await expect(page.getByText(/The selection changed/)).toBeVisible();
    await expect(start).toBeDisabled();
    id = await create(request, "/vocabulary", data);
    await page.getByRole("radio", { name: /^Recognition/ }).check();
    const starts: string[] = [];
    await page.route("**/practice/sessions", async (route) => {
      starts.push(route.request().headers()["idempotency-key"] + route.request().postData());
      if (starts.length === 1) {
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        await route.abort();
      } else await route.continue();
    });
    await start.click();
    await page.getByRole("button", { name: "Retry start" }).click();
    await expect(page.getByRole("heading", { name: data.word })).toBeVisible();
    expect(starts).toHaveLength(2);
    expect(starts[0]).toBe(starts[1]);
    const url = page.url();
    await page.getByRole("button", { name: "End Session" }).click();
    await page.getByRole("button", { name: "Save & Exit" }).click();
    await page.getByLabel("Reading language").selectOption("ko-KR");
    const unfinished = page.getByRole("region", { name: "Unfinished session" });
    await expect(unfinished).toContainText("Mandarin Chinese · Custom Practice");
    await expect(unfinished).toContainText("0 of 1 initial cards rated · 0 pending retries");
    await expect(page.getByRole("button", { name: "Start Daily Review" })).toBeDisabled();
    await unfinished.getByRole("button", { name: "Resume" }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole("heading", { name: data.word })).toBeVisible();
    const other = await context.newPage();
    await other.setViewportSize({ width: 768, height: 1024 });
    await other.goto("/practice");
    other.once("dialog", (dialog) => dialog.accept());
    await other.getByRole("button", { name: "Resume" }).click();
    await expect(other).toHaveURL(url);
    await other.getByRole("button", { name: "End Session" }).click();
    await other.getByRole("button", { name: "Save & Exit" }).click();
    other.once("dialog", (dialog) => dialog.accept());
    await other.getByRole("button", { name: "End session" }).click();
    await expect(other.getByRole("heading", { name: "Ended early" })).toBeVisible();
    await expect(other.getByText("N/A").first()).toBeVisible();
    await other.getByRole("link", { name: "Back to Practice" }).click();
    expect((await (await request.get(sessions + "/current")).json()).session).toBeNull();
    await other.getByLabel("Reading language").selectOption("zh-CN");
    await other.getByRole("radio", { name: /^10$/ }).check();
    await other.reload();
    const admission = other.waitForRequest("**/practice/sessions");
    await other.getByRole("button", { name: "Start Daily Review" }).click();
    expect((await admission).postDataJSON().config).toEqual({
      languageCode,
      workflow: "DAILY_REVIEW",
      direction: "RECOGNITION",
      size: "10",
    });
    await other.getByRole("button", { name: "End Session" }).click();
    await other.getByRole("button", { name: "Save & Exit" }).click();
    other.once("dialog", (dialog) => dialog.accept());
    await other.getByRole("button", { name: "End session" }).click();
    await expect(other.getByRole("heading", { name: "Ended early" })).toBeVisible();
    await expect(other.getByText("N/A").first()).toBeVisible();
    await other.getByRole("link", { name: "Back to Practice" }).click();
  } finally {
    await request.delete(api + "/vocabulary/" + id);
    await request.delete(api + "/items/" + item);
    await request.delete(api + "/topics/" + topic);
  }
});
