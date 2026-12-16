// Synthetic fixtures only. The new origin must start without the browser-local bookmark.
import { chromium, expect } from "@playwright/test";

const [phase, path, state] = process.argv.slice(2);
const baseURL = "http://127.0.0.1:" + (phase === "restored" ? 18446 : 18445);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    baseURL,
    storageState: phase === "after" ? state : undefined,
  });
  const item = await (await page.request.get("/api/v1" + path)).json();
  await page.goto(path);
  await expect(page.getByRole("region", { name: "Transcript" })).toHaveText(item.sourceText);
  const audio = page.locator("audio");
  await expect(audio).toHaveAttribute("src", new RegExp(item.audioAssetId + "$"));
  await expect(page.getByLabel("Playback position")).toBeEnabled();
  await expect(audio).toHaveJSProperty("paused", true);
  if (phase === "before") {
    const key = "taotale.playback.v1." + item.id + "." + item.audioAssetId;
    await page.evaluate((key) => localStorage.setItem(key, "250"), key);
    await page.context().storageState({ path: state });
  } else if (phase === "after") {
    await expect.poll(() => audio.evaluate((el) => el.currentTime)).toBeCloseTo(0.25, 2);
  } else {
    await expect(page.getByRole("button", { name: "Chapter 2 of 2" })).toBeVisible();
    await expect(audio).toHaveJSProperty("currentTime", 0);
  }
  console.log(phase, item.languageCode, "Reader verified");
} finally {
  await browser.close();
}
