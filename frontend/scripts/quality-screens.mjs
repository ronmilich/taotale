import assert from "node:assert/strict";
import { join } from "node:path";

export async function reviewScreens(browser, base, items, series, output) {
  const screens = [];
  for (const [width, height] of [
    [1280, 800],
    [1440, 960],
    [768, 1024],
  ]) {
    for (const theme of ["light", "dark"]) {
      const page = await browser.newPage({
        baseURL: base,
        viewport: { width, height },
        colorScheme: theme,
        hasTouch: width === 768,
      });
      page.on("dialog", (dialog) => void dialog.accept());
      const views = [
        ["library", "/library", "article h2"],
        ["series", "/series/" + series["zh-CN"], "#series-title"],
        ["library-import", "/import?category=library", "textarea"],
        ["editor", "/create", "textarea"],
        [
          "reader",
          "/items/" + items["zh-CN-long"],
          '[aria-label="Transcript"] [data-segment-index]',
        ],
        ["vocabulary", "/vocabulary", "tbody th button"],
        ["settings", "/settings", '[aria-labelledby="system-status-title"] dl'],
      ];
      for (const [name, path, selector] of views) {
        await page.goto(path);
        await page.locator(selector).first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
        if (name === "editor") {
          const title = page.getByLabel("Title", { exact: true });
          await title.fill("Morning at the tea house");
          await page
            .getByLabel("Source text", { exact: true })
            .fill("清晨，茶馆开门了。\n窗外的花带着露水。");
          await page.getByRole("link", { name: "Back to Library", exact: true }).click();
          await page.getByRole("dialog").getByRole("button", { name: "Stay", exact: true }).click();
          assert.equal(await title.inputValue(), "Morning at the tea house");
        }
        if (name === "vocabulary") {
          await page.getByRole("checkbox", { name: "Select all words on this page" }).check();
          assert.equal(await page.locator("tbody tr[data-selected=true]").count(), 10);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        const dimensions = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          clipped: [...document.querySelectorAll("main button,main summary,main a")]
            .filter((el) => {
              if (!el.getClientRects().length) return false;
              const box = el.getBoundingClientRect(),
                style = getComputedStyle(el);
              return (
                box.right > innerWidth + 1 ||
                box.left < -1 ||
                (style.overflowX === "hidden" && el.scrollWidth > el.clientWidth + 1)
              );
            })
            .map((el) => el.tagName + " " + el.textContent.slice(0, 30)),
        }));
        assert(
          dimensions.overflow <= 1 && !dimensions.clipped.length,
          name + " " + width + " " + theme + " " + JSON.stringify(dimensions),
        );
        const file = name + "-" + width + "-" + theme + ".png";
        await page.screenshot({ path: join(output, file), animations: "disabled" });
        screens.push(file);
        if (name === "reader") {
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          const clear = await page.evaluate(
            () =>
              document.querySelector('[aria-label="Transcript"]').getBoundingClientRect().bottom <=
              document.querySelector('[aria-label="Article audio"]').getBoundingClientRect().top +
                1,
          );
          assert(clear, "Last line covered by player");
        }
      }
      if (width === 768) {
        // Change system appearance and the vocabulary panel during playback.
        await page.goto("/items/" + items["ko-KR-short"]);
        const play = page.getByRole("button", { name: "Play", exact: true });
        await play.click();
        await page.waitForFunction(() => document.querySelector("audio").currentTime > 0.05);
        await page.evaluate(() => {
          window.qaRecording = document.querySelector("audio");
          window.qaTime = window.qaRecording.currentTime;
        });
        const otherTheme = theme === "light" ? "dark" : "light";
        await page.emulateMedia({ colorScheme: otherTheme });
        const vocabulary = page.getByRole("button", { name: "Article vocabulary", exact: true });
        await vocabulary.tap();
        await page.locator(`html[data-theme="${otherTheme}"]`).waitFor({ state: "attached" });
        assert.equal(await vocabulary.getAttribute("aria-expanded"), "true");
        assert(
          await page.evaluate(
            () =>
              window.qaRecording === document.querySelector("audio") &&
              !window.qaRecording.paused &&
              window.qaRecording.currentTime >= window.qaTime,
          ),
        );
        await page.locator("audio").evaluate((el) => el.pause());
        const part = page.locator("[data-segment-index]").first();
        await part.scrollIntoViewIfNeeded();
        const box = await part.boundingBox();
        const before = await page.locator("audio").evaluate((el) => el.currentTime);
        await page.mouse.move(box.x + 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 });
        await page.mouse.up();
        assert(
          await page.evaluate(() => !!getSelection().toString()),
          "Reader native selection failed",
        );
        assert.equal(await page.locator("audio").evaluate((el) => el.currentTime), before);
      }
      await page.close();
    }
  }
  const page = await browser.newPage({
    baseURL: base,
    viewport: { width: 768, height: 1024 },
    colorScheme: "dark",
  });
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/v1/library?**",
    async (route) => {
      await held;
      await route.fulfill({ status: 503, json: { error: { code: "SERVICE_UNAVAILABLE" } } });
    },
    { times: 1 },
  );
  await page.goto("/library", { waitUntil: "domcontentloaded" });
  await page.getByText("Loading articles…").waitFor();
  await page.screenshot({ path: join(output, "library-loading.png") });
  release();
  await page.getByRole("alert").filter({ hasText: "Could not load the Library" }).waitFor();
  await page.screenshot({ path: join(output, "library-error.png") });
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await page.locator("article h2").first().waitFor();
  await page.goto("/library?q=f7-absent-word");
  await page.getByText("No items match your filters").waitFor();
  await page.screenshot({ path: join(output, "library-empty.png") });
  await page.close();
  return [...screens, "library-loading.png", "library-error.png", "library-empty.png"];
}
