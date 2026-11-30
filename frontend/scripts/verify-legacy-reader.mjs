// Run against a restored local project. Output contains only aggregate evidence.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const base = new URL(process.argv[2]);
assert(["127.0.0.1", "localhost"].includes(base.hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL: base.origin });
  let articles = 0,
    segments = 0,
    covers = 0;
  for (let number = 1; ; number++) {
    const list = await page.request.get(
      "/api/v1/items?languageCode=zh-CN&status=published&page=" + number,
    );
    assert(list.ok());
    const batch = await list.json();
    for (const { id } of batch.items) {
      const response = await page.request.get("/api/v1/items/" + id);
      assert(response.ok());
      const item = await response.json();
      await page.goto("/items/" + id);
      await page.waitForFunction(() => document.querySelector("audio")?.readyState >= 1);
      const result = await page.evaluate(async (item) => {
        const root = document.querySelector('[aria-label="Transcript"]');
        const audio = document.querySelector("audio");
        const parts = [...root.querySelectorAll("[data-segment-index]")];
        const timing = item.transcript.segments;
        if (
          root.textContent !== item.sourceText ||
          parts.length !== timing.length ||
          new URL(audio.src).searchParams.get("audioAssetId") !== item.audioAssetId
        )
          return false;
        for (const [i, node] of parts.entries()) {
          const entry = timing[i],
            range = document.createRange();
          range.selectNodeContents(root);
          range.setEndBefore(node);
          if (
            range.toString().length !== entry.textStart ||
            node.textContent !== item.sourceText.slice(entry.textStart, entry.textEnd) ||
            Number(node.dataset.segmentIndex) !== entry.index
          )
            return false;
        }
        if (item.coverImageId) {
          const img = new Image();
          img.src = "/api/v1/storage/images/" + item.coverImageId;
          await img.decode();
          if (!img.naturalWidth || !img.naturalHeight) return false;
        }
        return true;
      }, item);
      assert(result, "Restored text, segment offsets, cover or recording pin differed");
      // Check the actual seek handler at every historical phrase, then sample
      // native playback at the beginning, middle and end of the recording.
      const timing = item.transcript.segments;
      for (const [index, segment] of timing.entries()) {
        await page
          .locator("[data-segment-index]")
          .nth(index)
          .evaluate((el) => el.click());
        await page
          .waitForFunction(
            ({ index, startMs }) =>
              document.querySelector('[data-active="true"]')?.dataset.segmentIndex ===
                String(index) &&
              Math.abs(document.querySelector("audio").currentTime * 1000 - startMs) <= 30,
            { index, startMs: segment.startMs },
            { timeout: 2500 },
          )
          .catch(async () => {
            const clock = await page.locator("audio").evaluate((el) => el.currentTime * 1000);
            throw new Error(
              `Seek at segment ${index} expected ${segment.startMs} ms, observed ${clock} ms`,
            );
          });
      }
      for (const index of new Set([0, Math.floor(timing.length / 2), timing.length - 1])) {
        await page
          .locator("[data-segment-index]")
          .nth(index)
          .evaluate((el) => el.click());
        await page.getByRole("button", { name: "Play", exact: true }).click();
        await page.waitForFunction(
          ({ startMs, endMs, index }) => {
            const audio = document.querySelector("audio"),
              ms = audio.currentTime * 1000;
            return (
              !audio.paused &&
              ms > startMs &&
              ms < endMs &&
              Number(document.querySelector('[data-active="true"]')?.dataset.segmentIndex) === index
            );
          },
          timing[index],
          { timeout: 2500 },
        );
        await page.locator("audio").evaluate((el) => el.pause());
      }
      articles++;
      segments += timing.length;
      if (item.coverImageId) covers++;
    }
    if (number * batch.pageSize >= batch.total || !batch.items.length) break;
  }
  assert(articles > 0);
  console.log(JSON.stringify({ chromium: browser.version(), articles, segments, covers }));
} finally {
  await browser.close();
}
