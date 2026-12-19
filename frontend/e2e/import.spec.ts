import { expect, test } from "@playwright/test";

test("reviews and corrects vocabulary without saving it", async ({ page, request }) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const existing = `現有 ${suffix}`;
  const fresh = `新詞 ${suffix}`;
  const seeded = await request.post("/api/v1/vocabulary", {
    data: {
      languageCode: "zh-CN",
      word: existing,
      meaning: "Original meaning",
      note: "Original note",
    },
  });
  expect(seeded.ok()).toBeTruthy();
  const lookup = async (word: string) =>
    (
      await request.get(
        `/api/v1/vocabulary/lookup?languageCode=zh-CN&word=${encodeURIComponent(word)}`,
      )
    ).json();
  const before = await lookup(existing);
  const writes: string[] = [];
  const previews: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (req) => {
    if (!new URL(req.url()).pathname.startsWith("/api/v1/") || req.method() === "GET") return;
    if (req.url().endsWith("/import/vocabulary/preview")) previews.push(req.postData() ?? "");
    else writes.push(req.url());
  });
  await page.goto("/library");
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Import Center" })).toBeVisible();
  const language = page.getByLabel("Import language");
  await expect(language).toHaveValue("zh-CN");
  const json = page.getByLabel("Vocabulary JSON");
  await json.fill(`[
    {"word":"${fresh}","meaning":"first"},
    {"word":"${fresh.replace(" ", "\\u3000")}","meaning":"second"},
    {"word":"${existing}","meaning":null},
    {"word":"bad","word":"ambiguous"},
    null
  ]`);
  await page.getByRole("button", { name: "Review import" }).click();
  const review = page.getByRole("dialog", { name: "Review vocabulary" });
  await expect(review).toBeVisible();
  await expect(review.getByRole("heading", { name: "Review vocabulary" })).toBeFocused();
  const select = (id: number) => review.getByRole("checkbox", { name: `Select row ${id}` });
  await expect(select(1)).toBeChecked();
  await expect(select(2)).not.toBeChecked();
  await expect(select(3)).not.toBeChecked();
  await expect(select(4)).toBeDisabled();
  await expect(select(5)).toBeDisabled();
  await select(2).focus();
  await page.keyboard.press("Space");
  await expect(select(1)).not.toBeChecked();
  await expect(select(2)).toBeChecked();
  await review.getByRole("button", { name: "Select visible updates" }).click();
  await expect(select(3)).toBeChecked();

  await review.getByRole("button", { name: "Edit row 3" }).click();
  await expect(review.getByRole("textbox", { name: "Word or phrase" })).toHaveAttribute(
    "readonly",
    "",
  );
  await expect(review.getByText("Original meaning")).toBeVisible();
  await expect(review.getByLabel("Meaning action")).toHaveValue("clear");
  await expect(review.getByLabel("Pinyin action")).toHaveValue("omit");
  await review.getByLabel("Note action").selectOption("value");
  await review.getByLabel("Note value").fill("Review note");
  await review.getByRole("button", { name: "Apply edits" }).click();
  await expect(review.getByRole("button", { name: "Edit row 3" })).toBeFocused();
  expect(JSON.parse(previews.at(-1) ?? "").entries[2]).toEqual({
    word: existing,
    meaning: null,
    note: "Review note",
  });
  expect(previews.at(-1)).toContain('"word":"bad","word":"ambiguous"');
  await expect(select(4)).toBeDisabled();
  await expect(select(3)).toBeChecked();
  await review.getByRole("button", { name: "Edit row 2" }).click();
  await review.getByRole("textbox", { name: "Word or phrase" }).fill(existing);
  await review.getByRole("button", { name: "Apply edits" }).click();
  await expect(select(2)).not.toBeChecked();
  await expect(select(3)).toBeChecked();
  await review.getByRole("button", { name: "Edit row 5" }).click();
  await review.getByRole("textbox", { name: "Word or phrase" }).fill(`修正 ${suffix}`);
  await review.getByRole("button", { name: "Apply edits" }).click();
  await expect(select(5)).toBeChecked();

  await review.getByLabel("Search rows").fill(existing);
  await review.getByLabel("Show rows").selectOption("duplicate");
  await expect(review.getByRole("row")).toHaveCount(3);
  await review.getByText("Batch Topics", { exact: false }).click();
  await review.getByLabel("Search Topics").fill("History");
  await review.getByRole("checkbox", { name: "History" }).check();
  await review
    .getByRole("checkbox", { name: "Also add these Topics to selected existing words" })
    .check();
  await expect(review.getByText("Batch Topics (1 selected)")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(review).not.toBeVisible();
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL(/\/import$/);
  page.once("dialog", (dialog) => void dialog.accept());
  await language.selectOption("ko-KR");
  await page.getByRole("button", { name: "Review import" }).click();
  await expect(review.getByText("Korean", { exact: true })).toBeVisible();
  await expect(select(2)).toBeChecked();
  await expect(select(3)).not.toBeChecked();
  page.once("dialog", (dialog) => void dialog.dismiss());
  await review.getByRole("button", { name: "Discard import" }).click();
  await expect(review).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await review.getByRole("button", { name: "Discard import" }).click();
  await expect(json).toHaveValue("");
  await expect(review).not.toBeVisible();
  expect(await lookup(existing)).toEqual(before);
  expect((await lookup(fresh)).entry).toBeNull();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("loads a UTF-8 file and keeps drafts out of browser storage", async ({ page }) => {
  await page.goto("/import");
  const source = page.getByLabel("Vocabulary JSON");
  const content = '[{"word":"도서관","meaning":"Library"}]';
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload file" }).click();
  await (
    await chooser
  ).setFiles({
    name: "vocabulary.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });
  await expect(source).toHaveValue(content);
  await expect(source.locator("..").locator("pre")).toHaveText(content);
  await expect(source).toHaveCSS("color", "rgba(0, 0, 0, 0)");
  await expect(
    page.getByText(`${new TextEncoder().encode(content).length} / 1,000,000 UTF-8 bytes`, {
      exact: false,
    }),
  ).toBeVisible();
  await source.focus();
  const guard = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(guard).toBe(true);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.goto("/import");
  await expect(source).toHaveValue("");
});
