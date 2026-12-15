// Run against a disposable Gin instance loaded with practice-results-scale.sql.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

const [baseURL, output] = process.argv.slice(2);
assert(
  output && /^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL),
  "Expected loopback test origin and JSON output path",
);
const targets = {
  standard: 500,
  reveal: 100,
  rate: 200,
  undo: 200,
  recovery: 500,
  preview: 400,
  all: 2000,
};
const browser = await chromium.launch({ args: ["--enable-precise-memory-info"] });
const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 960 } });
const results = { browser: browser.version(), samples: [], errors: [], summary: {} };
const button = (name) => page.getByRole("button", { name, exact: true });
const ready = async (locator) => {
  await locator.waitFor();
  await page.waitForFunction((el) => !el.disabled && el.isConnected, await locator.elementHandle());
};
const path = {
  standard: "sessions",
  all: "sessions",
  preview: "preview",
  rate: "rate",
  undo: "undo",
  reveal: "reveal",
};
page.on("pageerror", (err) => results.errors.push(err.name));
page.on("response", (r) => {
  if (r.status() >= 400) results.errors.push([new URL(r.url()).pathname, r.status()]);
});

async function measure(operation, locator, index) {
  let handle;
  if (locator) {
    await ready(locator);
    handle = await locator.elementHandle();
  } else await page.reload({ waitUntil: "domcontentloaded" });
  const data = await page.evaluate(
    async ({ el, operation, endpoint }) => {
      const begin = el ? performance.now() : 0;
      el?.click();
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const match = () => {
        const text = document.body.innerText;
        const visible = (selector) => document.querySelector(selector)?.getClientRects().length;
        switch (operation) {
          case "standard":
            return text.includes("0 of 30 initial") && visible("[aria-keyshortcuts=Space]:enabled");
          case "all":
            return (
              text.includes("0 of 20000 initial") && visible("[aria-keyshortcuts=Space]:enabled")
            );
          case "preview":
            return (
              text.includes("20000") &&
              [...document.querySelectorAll("button:enabled")].some((b) =>
                b.innerText.includes("Start Custom"),
              )
            );
          case "rate":
            return text.includes("1 of 30 initial") && visible("[aria-keyshortcuts=Space]:enabled");
          default:
            return visible('[aria-keyshortcuts="3"]:enabled') && text.includes("0 of 30 initial");
        }
      };
      while (!match()) {
        if (performance.now() - begin > 15000) throw Error(operation + " timed out");
        await frame();
      }
      // Allow a paint after the new controls become usable.
      await frame();
      const ms = performance.now() - begin;
      const api = performance
        .getEntriesByType("resource")
        .filter((r) => r.startTime >= begin && r.name.includes("/api/v1/practice/"));
      const request = api.find((r) =>
        endpoint
          ? new URL(r.name).pathname.endsWith("/" + endpoint)
          : r.name.includes("/sessions/"),
      );
      return { ms, api: request?.duration, heap: performance.memory?.usedJSHeapSize };
    },
    { el: handle, operation, endpoint: path[operation] },
  );
  assert(data.api > 0, "Missing resource timing for " + operation);
  results.samples.push({ operation, index, ...data });
  await handle?.dispose();
}
async function end() {
  await button("End Session").click();
  await button("End Session & View Results").click();
  await page.getByText("First-attempt success").waitFor();
  await page.getByRole("link", { name: "Back to Practice" }).click();
  await ready(button("Start Daily Review"));
}
function percentile(values, p) {
  return values.sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}
try {
  const response = await page.request.get(
    "/api/v1/practice/summary?languageCode=zh-CN&direction=MIXED",
  );
  const summary = await response.json();
  assert.equal(summary.usableEntries, 10000);
  assert.equal(summary.dueCards, 20000);
  assert.equal(summary.unfinishedSession, null);
  await page.goto("/practice");
  for (let i = 0; i <= 20; i++) {
    await measure("standard", button("Start Daily Review"), i);
    await measure("reveal", button("Reveal answer"), i);
    await measure("rate", page.locator('[aria-keyshortcuts="3"]'), i);
    await measure("undo", button("Undo"), i);
    await measure("recovery", null, i);
    await end();
    await button("Custom Practice").click();
    await ready(button("Start Custom Practice"));
    await page.getByRole("radio", { name: "All", exact: true }).check();
    await ready(button("Start Custom Practice"));
    // Alternate from Recognition so each measured preview changes the eligible count.
    await measure("preview", page.getByRole("radio", { name: /^Mixed/ }), i);
    await measure("all", button("Start Custom Practice"), i);
    await end();
    await button("Custom Practice").click();
    await page.getByRole("radio", { name: /^Recognition/ }).check();
    await ready(button("Start Custom Practice"));
    await button("Daily Review").click();
    console.log("Completed iteration", i);
  }
} catch (error) {
  results.errors.push(error.message);
  process.exitCode = 1;
} finally {
  for (const [operation, target] of Object.entries(targets)) {
    const rows = results.samples.filter((r) => r.index > 0 && r.operation === operation);
    const times = rows.map((r) => r.ms),
      api = rows.map((r) => r.api);
    const p95 = percentile(times, 0.95);
    results.summary[operation] = {
      n: rows.length,
      target,
      p50: percentile(times, 0.5),
      p95,
      api50: percentile(api, 0.5),
      api95: percentile(api, 0.95),
    };
    if (rows.length !== 20 || p95 > target) process.exitCode = 1;
  }
  if (results.errors.length) process.exitCode = 1;
  console.table(results.summary);
  console.error(results.errors);
  await writeFile(output, JSON.stringify(results, null, 2));
  await browser.close();
}
