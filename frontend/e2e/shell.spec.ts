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
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "New article" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const sidebar = page.getByRole("complementary", { name: "TaoTale sidebar" });
  const language = page.getByLabel("Reading language");
  await expect(language).toBeEnabled();
  await expect(language.locator("option")).toHaveText(["Korean", "Mandarin Chinese"]);
  await language.selectOption("ko-KR");
  await expect(sidebar.locator("img")).toHaveAttribute("src", "/assets/flags/kr.png");
  await page.goto("/items/hangzhou-morning-ko");
  await expect(page).toHaveURL(/\/items\/hangzhou-morning-ko$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "A quiet morning in Hangzhou" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  await expect(sidebar).toHaveCount(0);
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
  const newArticle = page.getByRole("link", { name: "New article" });
  await expect(newArticle).toHaveCSS("color", "rgb(33, 22, 51)");
  const sidebar = page.getByRole("complementary", { name: "TaoTale sidebar" });
  await sidebar.getByRole("button", { name: "Light mode" }).click();
  await expect(root).toHaveAttribute("data-theme", "light");
  await expect(newArticle).toHaveCSS("color", "rgb(255, 255, 255)");
  await sidebar.getByRole("button", { name: "Dark mode" }).click();
  await expect(root).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.route(/\/assets\/.*\.js$/, (route) => route.abort());
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(root).toHaveAttribute("data-theme", "dark");
});

test("collapses and expands the sidebar on desktop, tablet and phone", async ({ page }) => {
  await page.goto("/library");
  const sidebar = page.getByRole("complementary", { name: "TaoTale sidebar" });
  const collapse = sidebar.getByRole("button", { name: "Collapse sidebar" });
  const expand = sidebar.getByRole("button", { name: "Expand sidebar" });
  const brand = sidebar.getByRole("link", { name: "TaoTale", exact: true });

  const desktop = test.info().project.name === "desktop";
  await expect(sidebar).toHaveCSS("width", desktop ? "232px" : "72px");
  if (desktop) {
    await expect(brand).toBeVisible();
    await collapse.click();
    await expect(sidebar).toHaveCSS("width", "72px");
  }
  await expect(brand).toBeHidden();
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expand.click();
  await expect(sidebar).toHaveCSS("width", "232px");
  await expect(brand).toBeVisible();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await collapse.click();
  await expect(sidebar).toHaveCSS("width", "72px");
  await expect(brand).toBeHidden();

  await page.setViewportSize({ width: 390, height: 850 });
  await page.reload();
  const main = page.getByRole("main");
  await expect(sidebar).toHaveCSS("width", "60px");
  await expect(brand).toBeHidden();
  const mainWidth = await main.evaluate((element) => getComputedStyle(element).width);
  await expand.press("Enter");
  await expect(sidebar).toHaveCSS("width", "232px");
  await expect(brand).toBeVisible();
  await expect(main).toHaveCSS("width", mainWidth);

  const vocabulary = sidebar.getByRole("link", { name: "Vocabulary" });
  await vocabulary.press("Escape");
  await expect(sidebar).toHaveCSS("width", "60px");
  await expect(expand).toBeFocused();
  await expand.click();
  await vocabulary.click();
  await expect(main.getByRole("heading", { name: "Vocabulary" })).toBeVisible();
  await expect(sidebar).toHaveCSS("width", "60px");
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

test("exposes supported navigation and reading languages", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/library$/);
  const links = page.getByRole("navigation", { name: "Main navigation" }).getByRole("link");
  await expect(links).toHaveText(["Library", "Vocabulary", "Practice", "Import", "Settings"]);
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
