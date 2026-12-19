import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { gzipSync } from "node:zlib";

// Run last, after the timing samples. This session only exists on the disposable F7 stack.
async function practiceSession(base) {
  const sessionId = crypto.randomUUID();
  const response = await fetch(base + "/api/v1/practice/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({
      sessionId,
      config: {
        languageCode: "zh-CN",
        workflow: "CUSTOM",
        direction: "MIXED",
        size: "10",
        filters: { status: "LEARNING" },
      },
    }),
  });
  assert(response.ok, "Could not create the F7 Practice session");
  return sessionId;
}

export async function measureBundles({ browser, base, items, series, assets, measure }) {
  // Count every shipped file, even if no initial navigation requests it.
  const sizes = new Map();
  for (const path of assets) {
    const response = await fetch(base + path);
    assert(response.ok, "Cannot measure " + path);
    sizes.set(path, gzipSync(Buffer.from(await response.arrayBuffer())).length);
  }
  const total = (paths) => [...paths].reduce((sum, path) => sum + sizes.get(path), 0);
  const css = assets.filter((path) => path.endsWith(".css"));
  const js = assets.filter((path) => /\.m?js$/.test(path));
  assert(css.length && js.length);
  measure("production.css.gzipBytes", [total(css)], 12 * 1024, "max");
  measure("production.js.gzipBytes", [total(js)], 170 * 1024, "max");

  const item = "/items/" + items["zh-CN-long"];
  const cases = {
    "[...404]": ["/missing-page", "main h1"],
    index: ["/", "article h2"],
    library: ["/library", "article h2"],
    "series/[seriesId]": ["/series/" + series["zh-CN"], "#series-title"],
    create: ["/create", "#draft-title"],
    "items/[id]/edit": [item + "/edit", "#draft-title"],
    "items/[id]/index": [item, '[aria-label="Transcript"] [data-segment-index]'],
    vocabulary: ["/vocabulary", "tbody th button"],
    import: ["/import", "#import-json"],
    "practice/index": ["/practice", "main h1"],
    "practice/[id]": [
      "/practice/" + (await practiceSession(base)),
      '[aria-label="Practice session"] h1',
    ],
    settings: ["/settings", '[aria-labelledby="system-status-title"] dl'],
  };
  const routes = globSync("src/routes/**/*.tsx").map((file) =>
    file.replaceAll("\\", "/").slice("src/routes/".length, -4),
  );
  assert.deepEqual(
    Object.keys(cases).sort(),
    routes.sort(),
    "Every route needs a cold navigation fixture",
  );
  const visits = {};
  for (const [name, [path, selector]] of Object.entries(cases)) {
    // newPage creates a fresh context. Include shell, modulepreloads, redirect and route imports.
    const page = await browser.newPage({ baseURL: base });
    const loaded = new Set();
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (request.resourceType() === "script" || /\.m?js$/.test(url.pathname)) loaded.add(url.href);
    });
    try {
      await page.goto(path);
      await page.locator(selector).first().waitFor();
      await page.waitForLoadState("networkidle");
      const scripts = [...loaded]
        .map((url) => {
          const { origin, pathname } = new URL(url);
          assert(origin === base && sizes.has(pathname), "Unmeasured script " + url);
          return pathname;
        })
        .sort();
      assert(scripts.length, "No scripts loaded for " + name);
      const inline = await page.locator("script:not([src])").allTextContents();
      const inlineBytes = inline.reduce((sum, source) => sum + gzipSync(source).length, 0);
      visits[name] = { scripts, inlineBytes };
      measure("cold." + name + ".js.gzipBytes", [total(scripts) + inlineBytes], 115 * 1024, "max");
    } finally {
      await page.close();
    }
  }
  return { files: Object.fromEntries(sizes), visits };
}
