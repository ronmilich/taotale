# TAO-47 and TAO-48 quality baseline

> **16 December 2026** — The table below records the original Q1 gate. [Series M8](../../Q2/records/series-M8.md) now enforces 115 KiB of JavaScript per cold route and 170 KiB total under the approved lazy-loading amendment. Total CSS remains limited to 12 KiB. All three measurements use gzip.

## Supported viewport review

The MVP reference is Chromium at 100% browser zoom. The matrix covers 1280×800 and 1440×960 desktop viewports and a 768×1024 tablet viewport with touch emulation. The review covers the Library, Editor, Reader, Vocabulary and Settings in Iris light and dark. The browser checks horizontal overflow, action clipping, the last transcript line at the bottom of the scroll area, native control feedback, and retaining edits when the user chooses Stay. In the tablet Reader, the checks toggle the system theme and vocabulary disclosure while a recording is playing, then verify that selecting text leaves the playhead in place.

Library loading, failed request and filtered-empty screenshots exercise the messages and recovery action on the tablet. The screenshot review led to two changes. The Library search field now uses the same height, border and Iris colors as adjacent controls. The Editor's topic choices scroll inside the fieldset so a large catalog leaves the rest of the form within reach.

## Workload and method

Run `python scripts/quality.py` from the checkout with Docker, Python 3.11+, Node and Playwright Chromium installed. Each run uses a fresh loopback-only mock-speech Compose project and removes its disposable volumes when finished. F7 has 500 published items, 50 drafts and 5,000 vocabulary rows per language, with 100 shared Topics. Four short and long Mandarin and Korean articles go through the real upload, generation and publication endpoints. The fixture generator extends their verified assets and pins, adds vocabulary and Topic links, and checks the final per-language counts.

- API p95 measures 40 sequential loopback responses after five warmups for each endpoint, including JSON consumption. Library includes Favorites queries and Vocabulary includes later pages.
- First usable render measures navigation through the first visible card, word row or Reader phrase, allowing a paint for the result. Seven fresh Chromium contexts per page use cold browser caches. Reader measurements exclude the recording transfer.
- Reader synchronization samples actual native playback with both languages at 0.75×, 1×, 1.25× and 1.5×. The suite checks that every phrase highlights, measures pointer seek and clock-to-highlight lag, and watches for structural transcript mutations.
- Editor input uses 30 real browser keystrokes starting from 1,440 characters, timed from keydown to the second animation frame. Memory compares post-GC JavaScript heap and live DOM nodes to a warmed baseline over 20 Library → Reader → Vocabulary navigation cycles.
- Bundle size sums independently gzip-compressed production JS and CSS files across all routes. Fonts and media are excluded.

CI runs the same checks in its browser job and fails on a budget violation or a functional assertion. It uploads the synthetic screenshots and `quality.json` as the `tao-quality` artifact. Local runs save the same files in `.work/quality`.

## Reference results and enforced budgets

Measured 29 November 2026 on Windows 10 build 19045, AMD Ryzen 7 2700X, 16 logical CPUs, 16 GiB RAM, and Docker Desktop with PostgreSQL 17.11. The app used Go 1.27.4, schema revision 10, Node 24.19.0 and Playwright Chromium 159.0.8154.6. All 30 viewport/theme screenshots and the three Library state screenshots passed the review.

| Measure | Reference result | CI limit |
| --- | ---: | ---: |
| API p95, Library / item details | 30.8 / 28.6 ms | 400 ms each |
| API p95, vocabulary list / stats | 21.5 / 21.3 ms | 400 ms each |
| First usable Library / Vocabulary, p95 | 510.1 / 372.8 ms | 2,500 ms each |
| First usable Reader, p95, Mandarin / Korean | 365.5 / 396.4 ms | 2,000 ms each |
| Slowest pointer seek, Mandarin / Korean | 116.9 / 118.9 ms | 150 ms each |
| Longest sampled highlight transition lag, Mandarin / Korean | 0 / 0 ms | 150 ms each |
| Editor input to paint, p95 | 32.9 ms | 100 ms |
| Largest post-GC JavaScript heap increase | 0.71 MiB | 8 MiB |
| Largest live DOM node increase | 0 | 240 |
| Total production JS / CSS, gzip | 94.9 / 8.65 KiB | 115 / 12 KiB |

The Reader clock showed all timed phrases at every tested rate and made zero structural transcript changes. A reported lag of 0 ms means the highlight was current at the frame samples.
