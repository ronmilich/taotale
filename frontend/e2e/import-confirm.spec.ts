import { expect, test } from "@playwright/test";

const confirmPath = "/api/v1/import/vocabulary/confirm";
const lookup = (word: string) =>
  `/api/v1/vocabulary/lookup?languageCode=zh-CN&word=${encodeURIComponent(word)}`;

test("recovers a committed mixed import with the original confirmation intent", async ({
  page,
  request,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const existing = `已有 ${suffix}`;
  const created = `新词 ${suffix}`;
  const skipped = `跳过 ${suffix}`;
  const seeded = await request.post("/api/v1/vocabulary", {
    data: {
      languageCode: "zh-CN",
      word: existing,
      reading: "yǐyǒu",
      meaning: "Original",
      note: "Keep this",
      status: "ACQUIRED",
    },
  });
  expect(seeded.ok()).toBeTruthy();
  const original = await seeded.json();
  const untouched = `保留 ${suffix}`;
  const untouchedSeed = await request.post("/api/v1/vocabulary", {
    data: { languageCode: "zh-CN", word: untouched, meaning: "Keep", status: "ACQUIRED" },
  });
  expect(untouchedSeed.ok()).toBe(true);
  const before = await (await request.get(lookup(untouched))).json();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const confirmations: { key: string; body: string }[] = [];
  let committedId = "";
  await page.route(`**${confirmPath}`, async (route) => {
    confirmations.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postData() ?? "",
    });
    if (confirmations.length !== 1) return route.continue();
    const saved = await route.fetch({ maxRetries: 0 });
    expect(saved.ok()).toBeTruthy();
    committedId = (await saved.json()).importId;
    await gate;
    await route.abort("connectionreset");
  });

  await page.goto("/import");
  await page
    .getByLabel("Vocabulary JSON")
    .fill(
      JSON.stringify([
        { word: created, meaning: "New" },
        { word: existing },
        { word: skipped },
        { reading: 9 },
        { word: untouched, meaning: null },
      ]),
    );
  await page.getByRole("button", { name: "Review import" }).click();
  const review = page.getByRole("dialog", { name: "Review vocabulary" });
  await review.getByRole("button", { name: "Edit row 2" }).click();
  await review.getByLabel("Meaning action").selectOption("clear");
  await review.getByLabel("Note action").selectOption("value");
  await review.getByLabel("Note value").fill("Reviewed note");
  await review.getByRole("button", { name: "Apply edits" }).click();
  await review.getByRole("checkbox", { name: "Select row 2" }).check();
  await review.getByRole("checkbox", { name: "Select row 3" }).uncheck();
  await expect(review.getByText("1 to create · 1 to update · 3 to skip")).toBeVisible();
  try {
    await review.getByRole("button", { name: "Import 2 words" }).dblclick();
    await expect(review.getByText("Saving vocabulary…")).toBeVisible();
    await expect(review.getByRole("button", { name: "Import 2 words" })).toHaveCount(0);
    await expect(review.getByRole("button", { name: "Discard import" })).toHaveCount(0);
    await expect(review.getByRole("checkbox", { name: "Select row 2" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(review).toBeVisible();
    await expect.poll(() => committedId).not.toBe("");
    expect(confirmations).toHaveLength(1);
  } finally {
    release();
  }
  await expect(review.getByText("The save outcome is unknown.", { exact: false })).toBeVisible();
  await expect(review.getByRole("button", { name: "Discard import" })).toHaveCount(0);
  const selection = JSON.parse(confirmations[0].body);
  expect(selection.rows.map((row: { entry: { word: string } }) => row.entry.word)).toEqual([
    created,
    existing,
  ]);
  expect(selection.rows[1].entry).toEqual({ word: existing, meaning: null, note: "Reviewed note" });

  await review.getByRole("button", { name: "Recover import" }).click();
  const results = page.getByRole("region", { name: "Vocabulary saved" });
  await expect(results).toBeVisible();
  await expect(results.getByRole("heading", { name: "Vocabulary saved" })).toBeFocused();
  await expect(results.getByRole("definition")).toHaveText(["1", "1", "3", "1", "0", "0"]);
  await expect(results.getByText("Synchronization complete")).toBeVisible();
  expect(confirmations.length).toBeGreaterThanOrEqual(2);
  expect(
    confirmations.every(
      (confirmation) =>
        confirmation.key === confirmations[0].key && confirmation.body === confirmations[0].body,
    ),
  ).toBe(true);
  const replay = await request.post(confirmPath, {
    data: confirmations[0].body,
    headers: { "Content-Type": "application/json", "Idempotency-Key": confirmations[0].key },
  });
  expect((await replay.json()).importId).toBe(committedId);
  expect((await (await request.get(lookup(created))).json()).entry.status).toBe("LEARNING");
  expect((await (await request.get(lookup(skipped))).json()).entry).toBeNull();
  expect(await (await request.get(lookup(untouched))).json()).toEqual(before);
  expect((await (await request.get(lookup(existing))).json()).entry).toMatchObject({
    id: original.id,
    status: "ACQUIRED",
    reading: "yǐyǒu",
    meaning: null,
    note: "Reviewed note",
  });
  await results.getByRole("link", { name: "View vocabulary" }).click();
  await expect(page).toHaveURL(/\/vocabulary\?languageCode=zh-CN/);
});

test("refreshes a stale duplicate before confirming again", async ({ page, request }) => {
  const word = `變更 ${crypto.randomUUID().slice(0, 8)}`;
  const seed = await request.post("/api/v1/vocabulary", {
    data: { languageCode: "zh-CN", word, meaning: "Before review" },
  });
  expect(seed.ok()).toBeTruthy();
  const { id } = await seed.json();
  const keys: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith(confirmPath)) keys.push(req.headers()["idempotency-key"]);
  });
  await page.goto("/import");
  const source = JSON.stringify([{ word, meaning: "Reviewed meaning" }]);
  await page.getByLabel("Vocabulary JSON").fill(source);
  await page.getByRole("button", { name: "Review import" }).click();
  const review = page.getByRole("dialog");
  await expect(review.getByRole("button", { name: "Import 0 words" })).toBeDisabled();
  await review.getByRole("checkbox", { name: "Select row 1" }).check();
  const patched = await request.patch(`/api/v1/vocabulary/${id}`, {
    data: { meaning: "Concurrent edit" },
  });
  expect(patched.ok()).toBeTruthy();
  await review.getByRole("button", { name: "Import 1 word", exact: true }).click();
  await expect(review.getByRole("alert")).toContainText("Vocabulary metadata changed");
  await expect(review.getByRole("checkbox", { name: "Select row 1" })).toBeChecked();
  await review.getByRole("button", { name: "Refresh review" }).click();
  await expect(review.getByText("Review refreshed.", { exact: false })).toBeVisible();
  await expect(review.getByRole("checkbox", { name: "Select row 1" })).not.toBeChecked();
  await review.getByRole("button", { name: "Edit row 1" }).click();
  await expect(review.getByText("Concurrent edit", { exact: true })).toBeVisible();
  await expect(review.getByLabel("Meaning value")).toHaveValue("Reviewed meaning");
  await review.getByRole("button", { name: "Cancel edit" }).click();
  await review.getByRole("checkbox", { name: "Select row 1" }).check();
  await review.getByRole("button", { name: "Import 1 word", exact: true }).click();
  await expect(page.getByText("Synchronization not required")).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).not.toBe(keys[1]);
  await page.getByRole("button", { name: "Import another" }).click();
  await expect(page.getByLabel("Vocabulary JSON")).toHaveValue("");
});

test("retries synchronization through its dedicated route", async ({ page, request }) => {
  const word = `重試 ${crypto.randomUUID().slice(0, 8)}`;
  let importId = "";
  let confirmCalls = 0;
  let retryCalls = 0;
  let original: { key: string; body: string } | undefined;
  // Use the real confirmation and retry APIs. Inject a failed state into
  // the confirmed receipt so the UI branch is deterministic.
  await page.route(`**${confirmPath}`, async (route) => {
    confirmCalls++;
    original = {
      key: route.request().headers()["idempotency-key"],
      body: route.request().postData() ?? "",
    };
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    const receipt = await response.json();
    importId = receipt.importId;
    await route.fulfill({
      response,
      json: {
        ...receipt,
        sync: {
          state: "FAILED",
          errorCode: "SYNC_FAILED",
          retryAvailable: true,
          message: "Vocabulary is saved. Synchronization failed.",
        },
      },
    });
  });
  await page.route("**/api/v1/import/vocabulary/*/sync/retry", async (route) => {
    retryCalls++;
    expect(route.request().url()).toContain(`/${importId}/sync/retry`);
    await route.continue();
  });
  await page.goto("/import");
  await page.getByLabel("Vocabulary JSON").fill(JSON.stringify([{ word }]));
  await page.getByRole("button", { name: "Review import" }).click();
  await page.getByRole("button", { name: "Import 1 word", exact: true }).click();
  await expect(page.getByText("Vocabulary is saved. Synchronization failed.")).toBeVisible();
  await expect
    .poll(async () => {
      if (!original) return;
      const status = await request.post(confirmPath, {
        data: original.body,
        headers: { "Content-Type": "application/json", "Idempotency-Key": original.key },
      });
      return (await status.json()).sync.state;
    })
    .toBe("COMPLETED");
  await page.getByRole("button", { name: "Retry synchronization" }).click();
  await expect(page.getByText("Synchronization complete")).toBeVisible();
  expect(retryCalls).toBe(1);
  expect(confirmCalls).toBe(1);
});
