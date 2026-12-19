import { expect, test } from "@playwright/test";

for (const [language, instruction] of [
  ["zh-CN", "tone-marked Pinyin"],
  ["ko-KR", "Korean pronunciation"],
] as const) {
  test(`copies and reviews the ${language} example locally`, async ({ page, context, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    const unexpected: string[] = [];
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (
        url.origin !== origin ||
        (req.method() !== "GET" && url.pathname !== "/api/v1/import/vocabulary/preview") ||
        url.pathname.includes("/lists")
      )
        unexpected.push(req.url());
    });
    await page.goto("/import");
    await page.getByLabel("Import language").selectOption(language);
    const examples = page.getByRole("button", { name: "Examples", exact: true });
    await examples.click();
    await page.getByRole("button", { name: "View example and prompt" }).click();
    const guide = page.getByRole("dialog", { name: "Vocabulary example" });
    await expect(guide).toContainText(instruction);
    await page.keyboard.press("Escape");
    await expect(guide).not.toBeVisible();
    await examples.click();
    await page.getByRole("button", { name: "Copy AI prompt" }).click();
    await expect(page.getByRole("status")).toHaveText("AI prompt copied.");
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    expect(prompt).toContain(instruction);
    expect(prompt).toContain("reading, meaning and note");
    expect(prompt).toContain("Omit unavailable fields");
    await examples.click();
    await page.getByRole("button", { name: "Copy example JSON" }).click();
    await expect(page.getByRole("status")).toHaveText("Example JSON copied.");
    const example = await page.evaluate(() => navigator.clipboard.readText());
    await examples.click();
    await page.getByRole("button", { name: "Load example" }).click();
    await expect(page.getByLabel("Vocabulary JSON")).toHaveValue(example.replaceAll("\r\n", "\n"));
    const reviewing = page.waitForResponse((res) => res.url().endsWith("/vocabulary/preview"));
    await page.getByRole("button", { name: "Review import" }).click();
    const preview = await (await reviewing).json();
    expect(preview.languageCode).toBe(language);
    expect(preview.total).toBe(JSON.parse(example).length);
    expect(preview.counts.invalid).toBe(0);
    const dialog = page.getByRole("dialog", { name: "Review vocabulary" });
    await expect(dialog.getByRole("status").first()).toContainText("to create");
    await dialog.getByRole("button", { name: "Edit row 1" }).click();
    await dialog.getByLabel("Meaning value").fill("Local edit");
    await dialog.getByRole("button", { name: "Apply edits" }).click();
    await expect(dialog.getByRole("button", { name: "Edit row 1" })).toBeFocused();
    await dialog.getByLabel("Search rows").fill("Local edit");
    await expect(dialog.getByRole("row")).toHaveCount(2);
    await dialog.getByText("Batch Topics", { exact: false }).click();
    await dialog.getByRole("checkbox", { name: "History" }).check();
    page.once("dialog", (guard) => void guard.accept());
    await dialog.getByRole("button", { name: "Discard import" }).click();
    await page.reload();
    await expect(page.getByLabel("Vocabulary JSON")).toHaveValue("");
    expect(unexpected).toEqual([]);
  });
}

test("measures a reviewed 500-row mixed import", async ({ page, request }, testInfo) => {
  const prefix = `词 ${crypto.randomUUID()}`;
  const entries = Array.from({ length: 500 }, (_, i) => ({
    word: `${prefix} ${i}`,
    reading: "cí",
    meaning: `Reviewed meaning ${i}`,
  }));
  const existing = entries.slice(0, 250).map(({ word }, rowId) => ({
    rowId,
    entry: { word, meaning: "Original meaning" },
    expectedAction: "CREATE",
  }));
  const seed = await request.post("/api/v1/import/vocabulary/confirm", {
    headers: { "Idempotency-Key": crypto.randomUUID() },
    data: {
      languageCode: "zh-CN",
      reviewedCount: existing.length,
      rows: existing,
      topicIds: [],
      appendToExisting: false,
    },
  });
  expect(seed.ok()).toBe(true);
  await page.goto("/import");
  const source = JSON.stringify(entries);
  await page.getByLabel("Vocabulary JSON").fill(source);
  const review = page.getByRole("dialog", { name: "Review vocabulary" });
  const startReview = performance.now();
  await page.getByRole("button", { name: "Review import" }).click();
  await expect(review.getByRole("row")).toHaveCount(501);
  await expect(review.getByRole("status").first()).toHaveText(
    "250 to create · 0 to update · 250 to skip",
  );
  const reviewMs = performance.now() - startReview;
  await review.getByRole("button", { name: "Select visible updates" }).click();
  const save = review.getByRole("button", { name: "Import 500 words" });
  await expect(save).toBeEnabled();
  const startSave = performance.now();
  await save.click();
  const results = page.getByRole("region", { name: "Vocabulary saved" });
  await expect(results.getByRole("heading")).toBeFocused();
  const saveMs = performance.now() - startSave;
  await expect(results.getByRole("definition").nth(0)).toHaveText("250");
  await expect(results.getByRole("definition").nth(1)).toHaveText("250");
  await expect(results.getByRole("definition").nth(2)).toHaveText("0");
  await expect(results.getByRole("status")).toHaveText("Synchronization complete");
  await expect(results.getByRole("definition").nth(3)).toHaveText("250");
  console.log(
    `500 rows ${testInfo.project.name}, ${new TextEncoder().encode(source).length} bytes, review ${reviewMs.toFixed(0)} ms, save ${saveMs.toFixed(0)} ms`,
  );
});
