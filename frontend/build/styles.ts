import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "postcss";
import { normalizePath, type CSSOptions } from "vite";

// Stable file ordinals keep parallel transforms from changing the CSS and JS hashes.
export function productionCss() {
  const files = globSync("src/**/*.css")
    .map((file) => normalizePath(resolve(file)))
    .sort();
  const modules = new Map<string, Map<string, string>>();
  const properties = new Map<string, string>();
  const constants = new Map<string, string>();
  const fallbacks = new Set<string>();

  for (const file of files) {
    if (file.endsWith(".module.css")) modules.set(file, new Map());
    const css = readFileSync(file, "utf8");
    for (const match of css.matchAll(/var\(\s*(--[\w-]+)\s*,/g)) fallbacks.add(match[1]);
    parse(css, { from: file }).walkDecls(/^--/, (decl) => {
      const { prop, value } = decl;
      // Fold only single-definition, fixed Iris dimensions. Preserve theme and local overrides.
      if (
        !properties.has(prop) &&
        /^--(space|radius)-/.test(prop) &&
        /^\d+px$/.test(value) &&
        decl.parent?.type === "rule" &&
        decl.parent.selectors.includes(":root")
      ) {
        constants.set(prop, value);
      } else {
        constants.delete(prop);
      }
      if (!properties.has(prop)) properties.set(prop, "--" + properties.size.toString(36));
    });
  }
  for (const prop of fallbacks) constants.delete(prop);

  // Only properties declared by stylesheets are private. Reader positions and Topic
  // colors are supplied by the DOM and retain their public names.
  const compact = (prop: string) => properties.get(prop) ?? prop;
  return {
    modules: {
      generateScopedName(local, filename) {
        const file = normalizePath(filename);
        const names = modules.get(file);
        if (!names) throw new Error("Unexpected CSS module " + file);
        const index = names.size * files.length + files.indexOf(file);
        if (!names.has(local)) names.set(local, "c" + index.toString(36));
        return names.get(local)!;
      },
    },
    postcss: {
      plugins: [
        {
          postcssPlugin: "taotale-iris-tokens",
          Once(root) {
            root.walkDecls((decl) => {
              if (constants.has(decl.prop)) {
                decl.remove();
                return;
              }
              decl.prop = compact(decl.prop);
              decl.value = decl.value.replace(
                /var\(\s*(--[\w-]+)\s*(\))?/g,
                (_, prop, end) =>
                  (end && constants.get(prop)) || "var(" + compact(prop) + (end ?? ""),
              );
            });
          },
        },
      ],
    },
  } satisfies CSSOptions;
}
