import { expect, test } from "@playwright/test";

test("serves the Library, native controls and refreshed Reader from Gin", async ({
  page,
  request,
}) => {
  const unknownApi = await request.get("/api/v1/missing");
  expect(unknownApi.status()).toBe(404);
  expect((await unknownApi.json()).error.code).toBe("NOT_FOUND");
  await page.goto("/");
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole("banner").getByRole("link", { name: "New article" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your reading library" })).toHaveCount(0);
  const language = page.getByLabel("Reading language");
  await expect(language).toBeEnabled();
  await expect(language.locator("option")).toHaveText(["ko-KR", "zh-CN"]);
  await language.selectOption("ko-KR");
  await expect(page.getByRole("banner").locator("img")).toHaveAttribute(
    "src",
    "/assets/flags/kr.png",
  );
  await page.goto("/items/hangzhou-morning-ko");
  await expect(page).toHaveURL(/\/items\/hangzhou-morning-ko$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "A quiet morning in Hangzhou" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  await expect(page.locator("main [lang='ko-KR']")).toContainText("재스민");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await page.getByRole("link", { name: "Back to Library" }).click();
  await expect(language).toHaveValue("ko-KR");
});

test("persists appearance and initializes the theme before app scripts run", async ({ page }) => {
  await page.goto("/settings");
  const theme = page.getByRole("combobox", { name: "Appearance" });
  const root = page.locator("html");
  await expect(theme).toHaveValue("system");
  await theme.selectOption("dark");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.getByRole("link", { name: "Library" }).click();
  await expect(page.getByRole("region", { name: "Library filters" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.route(/\/assets\/.*\.js$/, (route) => route.abort());
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(root).toHaveAttribute("data-theme", "dark");
});

test("navigates between the Library, Editor and Vocabulary", async ({ page }) => {
  await page.goto("/library");
  await page.getByRole("link", { name: "New article" }).click();
  await expect(page.getByRole("heading", { name: "New article" })).toBeVisible();
  await page.getByRole("link", { name: "Vocabulary" }).click();
  await expect(page.getByRole("heading", { name: "Vocabulary" })).toBeVisible();
  await page.goto("/items/hangzhou-morning/edit");
  await expect(page.getByRole("heading", { name: "Edit article" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
});

test("exposes only MVP navigation and reading languages", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/library$/);
  const links = page.getByRole("navigation", { name: "Main navigation" }).getByRole("link");
  await expect(links).toHaveText(["Library", "Vocabulary", "Settings"]);
  const language = page.getByLabel("Reading language");
  await expect(language).toBeEnabled();
  expect(
    await language
      .locator("option")
      .evaluateAll((options) => options.map((option) => option.getAttribute("value")).sort()),
  ).toEqual(["ko-KR", "zh-CN"]);

  for (const path of [
    "/dashboard",
    "/generate",
    "/practice",
    "/vocabulary/practice",
    "/islands",
    "/login",
    "/billing",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
  for (const path of ["dashboard", "generate", "islands", "auth/login", "billing"]) {
    const response = await request.get(`/api/v1/${path}`);
    expect(response.status()).toBe(404);
    expect((await response.json()).error.code).toBe("NOT_FOUND");
  }
});
