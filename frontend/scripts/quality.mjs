import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem, release, platform } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { reviewScreens } from "./quality-screens.mjs";

const { base, items, series, assets, output } = JSON.parse(readFileSync(0, "utf8"));
const browser = await chromium.launch();
const report = {
  environment: {
    chromium: browser.version(),
    node: process.version,
    os: platform() + " " + release(),
    cpu: cpus()[0].model,
    logicalCPUs: cpus().length,
    memoryGiB: Math.round(totalmem() / 2 ** 30),
  },
  dataset: { published: 1000, drafts: 100, words: 10000, topics: 100, series: 40, chapters: 400 },
  measurements: {},
};
const failures = [];
function measure(name, samples, limit, statistic = "p95") {
  assert(samples.length && samples.every(Number.isFinite), "Missing samples for " + name);
  const sorted = [...samples].sort((a, b) => a - b);
  const value =
    sorted[statistic === "max" ? sorted.length - 1 : Math.ceil(sorted.length * 0.95) - 1];
  report.measurements[name] = { statistic, value: Number(value.toFixed(3)), limit, samples };
  console.log(`${name} ${report.measurements[name].value} / ${limit}`);
  if (value > limit) failures.push(name + " exceeded " + limit);
}
async function get(path) {
  const response = await fetch(base + path);
  assert(response.ok, "Request failed: " + path);
  return response;
}
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function apiMeasurements() {
  for (const [label, path] of Object.entries({
    library: (lang, i) =>
      "/library?languageCode=" + lang + (i % 3 === 0 ? "&favoritesOnly=true" : ""),
    items: (lang, i) => "/items?languageCode=" + lang + (i % 3 === 0 ? "&favoritesOnly=true" : ""),
    combined: (lang) =>
      "/library?languageCode=" +
      lang +
      "&status=published&difficulty=advanced&readingStatus=in_progress&sort=title_asc",
    seriesOnly: (lang) => "/library?type=series&languageCode=" + lang,
    seriesDetail: (lang) => "/series/" + series[lang],
    detail: (lang) => "/items/" + items[lang + "-long"],
    words: (lang, i) => "/vocabulary?languageCode=" + lang + (i % 3 === 0 ? "&page=8" : ""),
    stats: (lang) => "/vocabulary/stats?languageCode=" + lang,
  })) {
    const samples = [];
    for (let i = 0; i < 45; i++) {
      const start = performance.now();
      const result = await (await get("/api/v1" + path(i % 2 ? "ko-KR" : "zh-CN", i))).json();
      if (i >= 5) samples.push(performance.now() - start);
      if (label === "combined") assert(result.total > 0);
      if (label === "seriesOnly") assert.equal(result.total, 20);
      if (label === "seriesDetail") assert.equal(result.chapters.length, 10);
    }
    measure("api." + label + ".ms", samples, 400);
  }
  for (const [ext, limit] of [
    ["js", 115 * 1024],
    ["css", 12 * 1024],
  ]) {
    const paths = assets.filter((path) => path.endsWith("." + ext));
    assert(paths.length);
    let bytes = 0;
    for (const path of paths)
      bytes += gzipSync(Buffer.from(await (await get(path)).arrayBuffer())).length;
    measure("production." + ext + ".gzipBytes", [bytes], limit, "max");
  }
}
async function firstRender() {
  for (const [screen, route, selector, limit] of [
    ["library", "/library", "article h2", 2500],
    ["series", "/series/" + series["zh-CN"], "#series-title", 2500],
    ["vocabulary", "/vocabulary", "tbody th button", 2500],
    [
      "reader-zh-CN",
      "/items/" + items["zh-CN-long"],
      '[aria-label="Transcript"] [data-segment-index]',
      2000,
    ],
    [
      "reader-ko-KR",
      "/items/" + items["ko-KR-long"],
      '[aria-label="Transcript"] [data-segment-index]',
      2000,
    ],
  ]) {
    const samples = [];
    for (let i = 0; i < 7; i++) {
      const page = await browser.newPage({ baseURL: base });
      if (screen.startsWith("reader")) await page.route("**/audio?**", (route) => route.abort());
      await page.goto(route, { waitUntil: "commit" });
      await page.locator(selector).first().waitFor();
      await page.evaluate(frame);
      samples.push(
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now()))),
        ),
      );
      await page.close();
    }
    measure("render." + screen + ".ms", samples, limit);
  }
}
async function readerClock(page, lang) {
  const item = await (await get("/api/v1/items/" + items[lang + "-short"])).json();
  const segments = item.transcript.segments;
  await page.goto("/items/" + item.id);
  const speed = page.getByLabel("Playback speed");
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Playback position"]')?.disabled === false,
  );
  const seeks = [],
    drift = [];
  for (const rate of [0.75, 1, 1.25, 1.5]) {
    await speed.selectOption(String(rate));
    const data = await page.evaluate(
      async ({ segments, rate }) => {
        const audio = document.querySelector("audio");
        const parts = [...document.querySelectorAll("[data-segment-index]")];
        const root = parts[0].parentElement;
        let writes = 0;
        const observer = new MutationObserver((records) => (writes += records.length));
        observer.observe(root, { childList: true, subtree: true });
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const active = () => parts.findIndex((p) => p.dataset.active === "true");
        const latency = [];
        for (const index of [1, 0]) {
          const start = performance.now();
          parts[index].dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
          while (active() !== index && performance.now() - start < 1000) await frame();
          if (
            active() !== index ||
            Math.abs(audio.currentTime * 1000 - segments[index].startMs) > 2
          )
            throw Error("Seek missed its target");
          latency.push(performance.now() - start);
        }
        if (audio.playbackRate !== rate) throw Error("Wrong playback rate");
        await audio.play();
        let previous = -2,
          changed = performance.now(),
          worst = 0;
        const seen = new Set();
        const deadline = performance.now() + 5000;
        while (!audio.ended && performance.now() < deadline) {
          await frame();
          const now = performance.now(),
            t = audio.currentTime * 1000;
          const expected = segments.findIndex((s) => s.startMs <= t && t < s.endMs);
          if (previous !== expected) {
            changed = now;
            previous = expected;
          }
          if (active() !== expected) worst = Math.max(worst, now - changed);
          else seen.add(expected);
        }
        await frame();
        observer.disconnect();
        if (
          !audio.ended ||
          active() !== -1 ||
          segments.some((s) => !seen.has(s.index)) ||
          writes ||
          parts.some((p) => !p.isConnected)
        )
          throw Error("Unstable transcript or missing highlighted phrase");
        return { latency, worst };
      },
      { segments, rate },
    );
    seeks.push(...data.latency);
    drift.push(data.worst);
  }
  measure("seek." + lang + ".ms", seeks, 150, "max");
  measure("highlight." + lang + ".ms", drift, 150, "max");
}
async function inputLatency(page) {
  await page.goto("/create");
  const input = page.getByLabel("Source text", { exact: true });
  await input.fill("春天".repeat(720));
  await input.focus();
  await page.evaluate(() => {
    window.qaInputSamples = [];
    document.addEventListener(
      "keydown",
      (event) => {
        const start = event.timeStamp;
        requestAnimationFrame(() =>
          requestAnimationFrame(() => window.qaInputSamples.push(performance.now() - start)),
        );
      },
      true,
    );
  });
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("a");
    await page.waitForFunction((n) => window.qaInputSamples.length >= n, i + 1);
  }
  assert.equal((await input.inputValue()).length, 1470);
  measure("editor.inputToPaint.ms", await page.evaluate(() => window.qaInputSamples), 100);
}
async function memory(page) {
  await page.goto("/library");
  const cdp = await page.context().newCDPSession(page);
  async function sample() {
    await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize } = await cdp.send("Runtime.getHeapUsage");
    return { heap: usedSize, ...(await cdp.send("Memory.getDOMCounters")) };
  }
  async function cycle() {
    await page.getByRole("link", { name: "Read in Reader" }).first().click();
    await page.locator("audio").waitFor({ state: "attached" });
    await page.getByRole("link", { name: "Back to Library" }).click();
    await page.getByRole("link", { name: "Vocabulary", exact: true }).click();
    await page.locator("tbody th button").first().waitFor();
    await page.getByRole("link", { name: "Library", exact: true }).click();
    await page.locator("article h2").first().waitFor();
  }
  for (let i = 0; i < 3; i++) await cycle();
  const before = await sample(),
    samples = [];
  for (let i = 0; i < 20; i++) {
    await cycle();
    if ((i + 1) % 5 === 0) samples.push(await sample());
  }
  measure(
    "memory.heapGrowth.bytes",
    samples.map((s) => s.heap - before.heap),
    8 * 2 ** 20,
    "max",
  );
  measure(
    "memory.domGrowth.nodes",
    samples.map((s) => s.nodes - before.nodes),
    240,
    "max",
  );
  report.memory = { before, samples };
}
try {
  await apiMeasurements();
  await firstRender();
  const page = await browser.newPage({ baseURL: base, viewport: { width: 1440, height: 960 } });
  for (const lang of ["zh-CN", "ko-KR"]) await readerClock(page, lang);
  await memory(page);
  await inputLatency(page);
  await page.close();
  report.screens = await reviewScreens(browser, base, items, series, output);
  assert.equal(failures.length, 0, failures.join("; "));
} finally {
  writeFileSync(join(output, "quality.json"), JSON.stringify(report, null, 2));
  await browser.close();
}
