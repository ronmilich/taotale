import { defineConfig } from "oxlint";
import solidStrict from "eslint-plugin-solid/configs/v2-strict";

export default defineConfig({
  jsPlugins: ["eslint-plugin-solid"],
  ignorePatterns: ["**/*.gen.*", "dist"],
  settings: solidStrict.settings,
  rules: solidStrict.rules,
});
