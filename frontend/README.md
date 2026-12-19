# TaoTale frontend

The SolidJS app uses Vite's existing client build, Solid Router's lazy file routes and app-owned CSS Modules. The Iris tokens and base styles live in `src/styles/global.css`.

## Library and Series routes

The default `/library` page combines Series and standalone items. Content type, filters, sort and page use the URL. `/series/:seriesId` reads the ordered chapters and supports management. `/create?seriesId=…` appends on the first successful save or direct publication. The normal `/items/:itemId` Reader keeps its chapter snapshot until remount. Changing chapter disposes the old recording, then restores only the destination asset’s bookmark.

`/import` defaults to Vocabulary. `/import?category=library` opens [Items & Series](../docs/Q2/records/series-M7.md). Top-level `items` and `series` lists may be omitted or set to `null`. Each series still needs an `items` array for its chapters. Run the browser suite against a disposable mock installation. The [F7 checks](../scripts/quality.py) capture both themes and measure combined Library queries, Series details, repeated navigation and playback.

## Production size checks

Run `python scripts/quality.py` from the repository root with Docker and Playwright Chromium installed. The [bundle checks](scripts/quality-bundles.mjs) gzip each file independently and enforce 170 KiB of JavaScript and 12 KiB of CSS across the client. Each cold route also has a 115 KiB JavaScript limit, including the shell, preloads, shared chunks and inline scripts. Add a working URL and readiness selector to the check when adding a route. Inspect `.work/quality/quality.json` for the files loaded by each route.

The [Vite configuration](vite.config.ts) keeps page imports lazy and consolidates CSS into one stylesheet linked from the initial HTML. The [build helper](build/styles.ts) shortens scoped classes and private CSS custom properties and folds fixed Iris spacing and radii. Keep DOM-supplied properties such as Topic colors and playback position out of CSS declarations. Use `var()` fallbacks for those properties. Development retains readable names.

## Reader preferences

Use **Aa** to adjust text size, typeface, weight and line spacing. **Reset** restores typography and keeps the eye setting. The eye hides both vocabulary highlights and automatic tooltips. Selecting text to add a word and seeking by segment still work.

The [preference adapter](src/preferences/storage.ts) merges changes into `taotale.preferences.reader`. Its versioned `toolbar` object is shared across chapters and languages in this browser. The transcript resolves the typeface using the article language and [local font fallbacks](src/features/reader/fonts/README.md).

## Shared controls

Use the `ui-*` classes in `src/styles/components.css` on native elements. Feature CSS Modules handle placement and can override the primitive's custom properties for sizing and spacing.

- Use `ui-button` for a secondary action. Add `ui-button--primary`, `--quiet` or `--text` for emphasis, and combine with `--compact`, `--icon`, `--danger` or `--toggle` as needed. Each modifier uses the full `ui-button--` prefix.
- Use `ui-field` to group a `ui-label` and a `ui-input` or `ui-select`. Add label variants for stronger or muted text and `ui-select--full` for a full-width select. Use `ui-search` on the wrapper for a search input with an icon.
- Use `ui-dropdown` on a native popover and `ui-dialog` on a native dialog. Use `ui-badge` for status or category labels.

## Run and verify

Start Compose from `infra/` for PostgreSQL and the Gin API on port 8080. In `frontend/`, run `pnpm install --frozen-lockfile` and `pnpm dev`. Open `http://127.0.0.1:3000`. The development server accepts Origins from that URL and `http://localhost:3000`. The API proxy preserves Host so Gin can validate the browser origin on writes.

For local checks, run `pnpm api:check`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test --run` and `pnpm build`. The OpenAPI generator runs in `tools/contract/` with its pinned TypeScript 5 peer while the client uses TypeScript 7.

Compose builds and serves `dist/client` from Gin on the same origin as the API. For browser tests, use a disposable Compose project with `TAOTALE_BACKEND_TARGET=mock-runtime` and `TTS_MAX_GENERATIONS_PER_HOUR=240`. The desktop and tablet suites together create more recordings than the default hourly limit allows. This image includes the deterministic speech provider and FFmpeg. Use separate PostgreSQL and media volumes because the tests create drafts and audio assets.

Install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:e2e`. Set `TAOTALE_E2E_URL` to the test stack’s origin, or use the default `http://127.0.0.1:18080`.

## Library sample cover

Built-in ImageGen created the [sample cover](src/features/library/hangzhou-tea.webp).

### Generation prompt

> Photorealistic editorial landscape cover photograph for a calm modern language-reading library card, 1.85:1 horizontal composition. Early morning in a quiet tea room in Hangzhou, seen from a dark walnut table beside an open traditional lattice window. A single celadon teacup and saucer at lower left, jasmine petals, and softly blurred purple irises with green leaves just outside the window. Warm ivory window light, muted lilac and sage accents, restrained film grain, natural depth of field, sophisticated travel editorial photography. Main objects within central band for landscape cropping. No people, no text, no lettering, no border, no graphics.
