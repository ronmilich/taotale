// @vitest-environment node
import { resolve } from "node:path";
import postcss from "postcss";
import { expect, test } from "vitest";
import { productionCss } from "./styles";

test("compact module names are unique across files regardless of transform order", () => {
  const shell = resolve("src/components/Shell.module.css");
  const page = resolve("src/components/Page.module.css");
  const first = productionCss().modules.generateScopedName;
  const second = productionCss().modules.generateScopedName;
  const a = first("panel", shell);
  const b = first("panel", page);
  expect(a).not.toBe(b);
  expect(first("title", shell)).not.toBe(a);
  expect(first("panel", shell)).toBe(a);
  expect(second("panel", page)).toBe(b);
  expect(second("panel", shell)).toBe(a);
});

test("production styles preserve theme overrides, nested fallbacks and DOM-supplied values", async () => {
  const transform = postcss(productionCss().postcss.plugins);
  const css = async (input: string) => (await transform.process(input, { from: undefined })).css;
  const theme = await css(":root{--color-text:black}[data-theme=dark]{--color-text:white}");
  const key = theme.match(/(--[a-z0-9]+):black/)![1];
  expect(theme).toContain(key + ":white");
  expect(await css(".a{color:var(--topic-light-text,var(--color-text));gap:var(--space-8)}")).toBe(
    ".a{color:var(--topic-light-text,var(" + key + "));gap:8px}",
  );
  const dynamic = ".b{left:var(--tooltip-x);width:var(--timeline-progress)}";
  expect(await css(dynamic)).toBe(dynamic);
});
