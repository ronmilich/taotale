import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { platform, release } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const mode = process.argv[2];
if (process.argv.length !== 3 || !["--live", "--mock"].includes(mode)) {
  throw new Error("Use --mock for a rehearsal or --live to authorize two billable Azure requests.");
}
const live = mode === "--live";
const provider = live ? "azure" : "mock";
const fixtures = [
  {
    language: "zh-CN",
    voice: "zh-CN-XiaoxiaoNeural",
    title: "图书馆的一天",
    source: "今天我去了图书馆。那里有很多有趣的书。明天我还想去。",
    word: "图书馆",
    meaning: "Library",
  },
  {
    language: "ko-KR",
    voice: "ko-KR-SunHiNeural",
    title: "도서관에 간 날",
    source: "오늘 도서관에 갔어요. 재미있는 책이 많았어요. 내일도 가고 싶어요.",
    word: "도서관",
    meaning: "Library",
  },
];

const root = fileURLToPath(new URL("../../", import.meta.url));
const project = "taotale-speech-smoke-" + randomUUID();
const work = join(root, ".work");
mkdirSync(work, { recursive: true });
const output = mkdtempSync(join(work, "tao50-" + provider + "-"));
console.log("Evidence directory " + output);
const report = {
  provider,
  startedAt: new Date().toISOString(),
  host: platform() + " " + release(),
  node: process.version,
  results: {},
  listening: live ? "pending human review" : "mock rehearsal",
};
function save() {
  writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
}

function compose(args, capture = false) {
  const result = spawnSync(
    "docker",
    [
      "compose",
      "--env-file",
      join(root, live ? "infra/.env" : "infra/.env.example"),
      "-f",
      join(root, "infra/compose.yaml"),
      "-p",
      project,
      ...args,
    ],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
      env: {
        ...process.env,
        POSTGRES_PASSWORD: randomPassword,
        PORT: "0",
        TAOTALE_BACKEND_TARGET: live ? "speech-runtime" : "mock-runtime",
        TAOTALE_DEV_ORIGIN: "",
        CLEANUP_INTERVAL: "1h",
        TTS_MAX_CONCURRENT_GENERATIONS: "1",
        TTS_MAX_GENERATIONS_PER_HOUR: "2",
        ...(live ? {} : { AZURE_SPEECH_KEY: "", AZURE_SPEECH_REGION: "" }),
      },
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Docker Compose " + args[0] + " failed.");
  return result.stdout?.trim();
}
const randomPassword = randomUUID();

async function connect(browser) {
  const address = compose(["port", "api", "8080"], true);
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const baseURL = "http://" + address;
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(baseURL + "/health/ready", { signal: AbortSignal.timeout(2500) }))
            .status;
        } catch {
          return 0;
        }
      },
      { timeout: 45_000 },
    )
    .toBe(200);
  return browser.newContext({ baseURL, viewport: { width: 1440, height: 960 } });
}

async function json(context, path) {
  const response = await context.request.get(path);
  assert.equal(response.status(), 200, path);
  return response.json();
}

function lookup(fixture) {
  return (
    "/api/v1/vocabulary/lookup?" +
    new URLSearchParams({
      languageCode: fixture.language,
      word: fixture.word,
    })
  );
}

async function openReader(page, fixture, item) {
  await page.goto("/items/" + item.id);
  await expect(page.getByRole("heading", { name: fixture.title, exact: true })).toBeVisible();
  const transcript = page.getByRole("region", { name: "Transcript" });
  assert.equal(await transcript.textContent(), fixture.source);
  await expect(transcript.locator("[data-segment-index]")).toHaveCount(
    item.transcript.segments.length,
  );
  const player = page.getByRole("region", { name: "Article audio" });
  await expect(player.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  const audio = player.locator("audio");
  await expect(audio).toHaveAttribute("src", new RegExp("audioAssetId=" + item.audioAssetId + "$"));
  await expect.poll(() => audio.evaluate((element) => element.duration)).toBeGreaterThan(0);
  return { transcript, player };
}

async function playback(page, player, segments, durationMs) {
  // Start with the native control and sample the same clock the Reader uses.
  await player.getByRole("button", { name: "Play", exact: true }).click();
  const result = await page.evaluate(
    async ({ segments, durationMs }) => {
      const audio = document.querySelector('[aria-label="Article audio"] audio');
      const transcript = document.querySelector('[aria-label="Transcript"]');
      const seen = new Set();
      let previous = -2;
      let changedAt = performance.now();
      let worstMismatchMs = 0;
      const until = changedAt + durationMs + 6000;
      while (!audio.ended && performance.now() < until) {
        await new Promise((frame) => requestAnimationFrame(frame));
        const ms = audio.currentTime * 1000;
        const expected = segments.findIndex(({ startMs, endMs }) => startMs <= ms && ms < endMs);
        const current = transcript.querySelector('[data-active="true"]');
        const active = current ? Number(current.dataset.segmentIndex) : -1;
        const now = performance.now();
        if (expected !== previous) {
          previous = expected;
          changedAt = now;
        }
        if (active === expected && expected >= 0) seen.add(expected);
        if (active !== expected) worstMismatchMs = Math.max(worstMismatchMs, now - changedAt);
      }
      return {
        ended: audio.ended,
        highlightedSegments: [...seen].sort((a, b) => a - b),
        worstMismatchMs: Math.round(worstMismatchMs),
      };
    },
    { segments, durationMs },
  );
  assert.equal(result.ended, true, "Playback did not finish.");
  assert.deepEqual(
    result.highlightedSegments,
    segments.map(({ index }) => index),
  );
  assert.ok(result.worstMismatchMs <= 150, "Reader fell more than 150 ms behind the audio clock.");
  return result;
}

async function collect(page, transcript, fixture) {
  await transcript.evaluate((element, word) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent.indexOf(word);
      if (start < 0) continue;
      window.getSelection().setBaseAndExtent(node, start, node, start + word.length);
      return;
    }
    throw new Error("Vocabulary fixture was not found in a single transcript run.");
  }, fixture.word);
  await page.getByRole("button", { name: "Add word to vocabulary" }).click();
  const dialog = page.getByRole("dialog", { name: "Add to Vocabulary" });
  await expect(dialog.getByLabel("Word or phrase")).toHaveValue(fixture.word);
  await dialog.getByLabel("Meaning").fill(fixture.meaning);
  await dialog.getByRole("button", { name: "Save Word" }).click();
  await expect(dialog).toHaveCount(0);
}

async function recording(context, item) {
  const audioPath = `/api/v1/items/${item.id}/audio/download?audioAssetId=${item.audioAssetId}`;
  const response = await context.request.get(audioPath);
  assert.equal(response.status(), 200);
  assert.match(response.headers()["content-type"], /^audio\/mpeg\b/);
  const mp3 = await response.body();
  assert.ok(mp3.length > 0);
  return mp3;
}

async function verifyVocabulary(context, fixture, itemId) {
  const { entry } = await json(context, lookup(fixture));
  assert.equal(entry.languageCode, fixture.language);
  assert.equal(entry.word, fixture.word);
  assert.equal(entry.meaning, fixture.meaning);
  const detail = await json(context, "/api/v1/vocabulary/" + entry.id);
  assert.ok(
    detail.references.some((reference) => reference.itemId === itemId && reference.manualLinked),
  );
  return entry.id;
}

async function generate(context, page, fixture, result, allowAdmission) {
  const { language, title, source } = fixture;
  const voice = live ? fixture.voice : language + "-mock";
  await page.goto("/create");
  await page.getByRole("combobox", { name: "Item language" }).selectOption(language);
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Source text", { exact: true }).fill(source);
  await page.getByRole("button", { name: "Save Draft", exact: true }).click();
  await expect(page).toHaveURL(/\/create\?draftId=/);
  const id = new URL(page.url()).searchParams.get("draftId");
  const itemPath = "/api/v1/items/" + id;
  const audio = page.getByRole("region", { name: "Audio", exact: true });
  await expect(audio.getByLabel("Voice")).toHaveValue(voice);
  await expect(audio.getByLabel("Speaking rate")).toHaveValue("1");
  allowAdmission(itemPath + "/audio/generate");
  const [admission] = await Promise.all([
    page.waitForResponse(
      (response) => new URL(response.url()).pathname === itemPath + "/audio/generate",
    ),
    audio.getByRole("button", { name: "Generate Audio" }).click(),
  ]);
  const body = await admission.json();
  assert.equal(admission.status(), 202, body.error?.code ?? "Generation admission failed.");
  Object.assign(result, { itemId: id, voice, generationId: body.generationId });
  save();
  const jobPath = itemPath + "/audio/generations/" + body.generationId;
  let job;
  await expect
    .poll(
      async () => {
        job = await json(context, jobPath);
        return ["READY", "FAILED"].includes(job.jobStatus);
      },
      { timeout: 45_000 },
    )
    .toBe(true);
  result.generation = { status: job.status, jobStatus: job.jobStatus, code: job.errorCode };
  save();
  assert.equal(job.status, "READY", job.errorCode ?? "Recording unavailable.");

  const publish = page.getByRole("button", { name: "Publish to Library" });
  await expect(publish).toBeEnabled({ timeout: 8000 });
  await publish.click();
  await expect(page).toHaveURL(new RegExp("/items/" + id + "$"));
  const item = await json(context, itemPath);
  assert.equal(item.status, "published");
  assert.equal(item.languageCode, language);
  assert.equal(item.voiceId, voice);
  assert.equal(item.sourceText, source);
  assert.equal(item.audioAssetId, job.audioAssetId);
  assert.ok(item.transcript.segments.length >= 2);
  const mp3 = await recording(context, item);
  writeFileSync(join(output, language + ".mp3"), mp3);
  Object.assign(result, {
    audioAssetId: item.audioAssetId,
    recording: { file: language + ".mp3", bytes: mp3.length, sha256: digest(mp3) },
    transcript: item.transcript,
  });
  save();
  const { transcript, player } = await openReader(page, fixture, item);
  result.playback = await playback(
    page,
    player,
    item.transcript.segments,
    item.transcript.durationMs,
  );
  await collect(page, transcript, fixture);
  result.vocabularyId = await verifyVocabulary(context, fixture, id);
}

function digest(mp3) {
  return createHash("sha256").update(mp3).digest("hex");
}

async function reopen(context, fixture, result) {
  const item = await json(context, "/api/v1/items/" + result.itemId);
  assert.equal(item.status, "published");
  assert.equal(item.audioAssetId, result.audioAssetId);
  assert.deepEqual(item.transcript, result.transcript);
  assert.equal(digest(await recording(context, item)), result.recording.sha256);
  assert.equal(await verifyVocabulary(context, fixture, item.id), result.vocabularyId);
  const page = await context.newPage();
  const { player } = await openReader(page, fixture, item);
  await player.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(() => player.locator("audio").evaluate((element) => element.currentTime))
    .toBeGreaterThan(0);
  await page.close();
  result.reopened = true;
}

async function exercise(browser) {
  const context = await connect(browser);
  report.runtime = await json(context, "/api/v1/system/status");
  assert.equal(report.runtime.speech.provider, provider);
  assert.equal(report.runtime.speech.available, true);
  if (live) assert.equal(report.runtime.speech.azureConfigured, true);

  // Allow only the selected draft's first admission. Browser recovery, preview
  // or duplicate submissions cannot spend a second request for the locale.
  let admissionPath;
  await context.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (
      request.method() === "POST" &&
      (/\/audio\/generate$/.test(path) || path.includes("/tts/previews"))
    ) {
      if (path !== admissionPath) {
        await route.abort();
        return;
      }
      admissionPath = undefined;
    }
    await route.continue();
  });
  for (const fixture of fixtures) {
    const result = { title: fixture.title, source: fixture.source, word: fixture.word };
    report.results[fixture.language] = result;
    const page = await context.newPage();
    try {
      await generate(context, page, fixture, result, (path) => {
        admissionPath = path;
      });
    } catch (error) {
      result.error = String(error);
    } finally {
      admissionPath = undefined;
      await page.close();
      save();
    }
  }
  await context.close();
  compose(["stop"]);
  compose(["up", "-d", "--wait", "--no-build"]);
  const restarted = await connect(browser);
  for (const fixture of fixtures) {
    const result = report.results[fixture.language];
    if (result.error) continue;
    try {
      await reopen(restarted, fixture, result);
    } catch (error) {
      result.error = String(error);
    } finally {
      save();
    }
  }
  await restarted.close();
  assert.ok(
    Object.values(report.results).every((result) => result.reopened),
    "Bilingual smoke failed. See report.json for each language.",
  );
}

const browser = await chromium.launch();
try {
  report.chromium = browser.version();
  compose(["up", "--build", "-d", "--wait"]);
  await exercise(browser);
  report.automatedChecks = "passed";
  console.log("Automated checks passed for Mandarin and Korean.");
} catch (error) {
  report.automatedChecks = "failed";
  report.error = String(error);
  throw error;
} finally {
  report.finishedAt = new Date().toISOString();
  save();
  await browser.close();
  compose(["down", "--volumes", "--rmi", "local"]);
}
