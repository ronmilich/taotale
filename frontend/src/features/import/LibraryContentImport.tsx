import { BookOpen } from "@lucide/solid";
import { useBeforeLeave } from "@solidjs/router";
import { Show, createMemo, createSignal, onCleanup, onSettled } from "solid-js";
import {
  ApiError,
  importLibrary,
  type LibraryImport,
  type LibraryImportResult,
} from "../../api/client";
import { useTopics } from "../topics/TopicsProvider";
import styles from "./Import.module.css";
import JsonSource, { ImportFooter, ImportTools, readJsonFile } from "./JsonSource";
import { maxBytes, utf8Bytes } from "./review";

const example = JSON.stringify(
  {
    items: [
      {
        title: "Morning",
        languageCode: "ko-KR",
        text: "좋은 아침이에요.",
        difficulty: "beginner",
        notes: null,
        isFavorite: false,
      },
    ],
    series: [
      {
        title: "Tea",
        languageCode: "zh-CN",
        description: "Two short readings",
        topics: ["Culture"],
        items: [
          { title: "Green tea", text: "绿茶很香。" },
          { title: "Black tea", text: "我喜欢喝红茶。", topics: ["Daily Life"] },
        ],
      },
    ],
  } satisfies LibraryImport,
  null,
  2,
);

type Attempt = Readonly<{ key: string; body: string; expires: number }>;
type Problem = "unknown" | "expired" | "conflict";

function rejection(error: ApiError) {
  const details = error.details as { fields?: { path: string; message: string }[] } | undefined;
  const field = details?.fields?.[0];
  return field ? field.path + " · " + field.message : error.message;
}

export default function LibraryContentImport() {
  const topics = useTopics();
  const [source, setSource] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [problem, setProblem] = createSignal<Problem>();
  const [receipt, setReceipt] = createSignal<LibraryImportResult>();
  const bytes = createMemo(() => utf8Bytes(source()));
  const locked = () => busy() || !!problem();
  let attempt: Attempt | undefined;
  let request: AbortController | undefined;
  let fileRead = 0;
  let guide!: HTMLDialogElement;

  onCleanup(() => {
    fileRead++;
    request?.abort();
    request = undefined;
  });
  useBeforeLeave((event) => {
    if (event.defaultPrevented) return;
    if (
      busy() ||
      (source() &&
        !window.confirm(
          problem()
            ? "The import may already be saved. Leave and lose this recovery request?"
            : "Discard the current Items & Series import?",
        ))
    )
      event.preventDefault();
  });
  onSettled(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!source()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  function change(value: string) {
    if (locked()) return;
    fileRead++;
    setSource(value);
    setError("");
  }
  function replace(value: string) {
    if (!source() || window.confirm("Replace the current Items & Series JSON?")) change(value);
  }
  async function loadFile(file: File) {
    const reading = ++fileRead;
    try {
      const text = await readJsonFile(file);
      if (reading === fileRead) replace(text);
    } catch (cause) {
      if (reading === fileRead)
        setError(
          cause instanceof TypeError
            ? "Choose a valid UTF-8 JSON file."
            : "Choose a readable JSON file of at most 1,000,000 UTF-8 bytes.",
        );
    }
  }
  function start() {
    if (request || attempt || !source().trim() || bytes() > maxBytes) return;
    if (!source().isWellFormed()) {
      setError("Remove incomplete Unicode characters before importing.");
      return;
    }
    fileRead++;
    attempt = {
      body: source(),
      key: crypto.randomUUID(),
      expires: Date.now() + 24 * 60 * 60 * 1000,
    };
    void send(attempt, false);
  }
  function recover() {
    if (!attempt || request || problem() !== "unknown") return;
    if (Date.now() >= attempt.expires) {
      setProblem("expired");
      return;
    }
    void send(attempt, true);
  }
  function release() {
    if (
      request ||
      !window.confirm(
        "The original import may have succeeded. A new import can create duplicates. Return to editing this JSON?",
      )
    )
      return;
    attempt = undefined;
    setProblem(undefined);
    focusInput();
  }
  async function send(current: Attempt, recovery: boolean) {
    const active = new AbortController();
    request = active;
    setError("");
    setBusy(true);
    setProblem(undefined);
    let result: LibraryImportResult;
    try {
      result = await importLibrary(
        current.body,
        current.key,
        AbortSignal.any([active.signal, AbortSignal.timeout(15000)]),
      );
      const counts = [
        result.standaloneItemsCreated,
        result.seriesCreated,
        result.chaptersCreated,
        result.topicsCreated,
      ];
      // Validate the receipt only after the strict server decoder has accepted
      // the exact JSON. Sending a reserialized document would lose duplicate keys.
      const document = JSON.parse(current.body) as LibraryImport;
      const series = document.series ?? [];
      if (
        !counts.every((n) => Number.isSafeInteger(n) && n >= 0) ||
        result.standaloneItemsCreated !== (document.items?.length ?? 0) ||
        result.seriesCreated !== series.length ||
        result.chaptersCreated !== series.reduce((sum, s) => sum + s.items.length, 0)
      )
        throw new Error("Invalid counts");
    } catch (cause) {
      if (request !== active) return;
      if (cause instanceof ApiError && cause.status === 409) {
        setProblem(cause.code === "IDEMPOTENCY_KEY_EXPIRED" ? "expired" : "conflict");
      } else if (
        !recovery &&
        cause instanceof ApiError &&
        [400, 403, 413, 415].includes(cause.status)
      ) {
        attempt = undefined;
        setError(rejection(cause));
      } else setProblem("unknown");
      return;
    } finally {
      if (request === active) {
        request = undefined;
        setBusy(false);
      }
    }
    if (active.signal.aborted) return;
    attempt = undefined;
    if (!result.standaloneItemsCreated && !result.seriesCreated) {
      setError("Nothing to import. Add at least one standalone item or Series.");
      return;
    }
    setReceipt(result);
    setSource("");
    topics.reload();
  }
  function focusInput() {
    requestAnimationFrame(() => document.getElementById("import-json")?.focus());
  }
  return (
    <section class={styles.content} aria-label="Items & Series">
      <Show
        when={receipt()}
        fallback={
          <>
            <ImportTools load={loadFile} disabled={locked()}>
              <button
                class="ui-button ui-button--text"
                type="button"
                onClick={() => guide.showModal()}
              >
                <BookOpen size={17} aria-hidden="true" /> JSON guide
              </button>
            </ImportTools>
            <dialog class="ui-dialog" aria-labelledby="format-title" ref={guide}>
              <h2 id="format-title">JSON format</h2>
              <p>
                Use <code>items</code>, <code>series</code>, or both. Omit an unused list or set it
                to <code>null</code>.
              </p>
              <p>
                Each standalone item and series needs a title and languageCode (zh-CN or ko-KR).
                Each series needs an items array for its chapters. Use [] for an empty series.
                Chapters inherit the series language.
              </p>
              <p>
                Each item needs text (up to 1,500 UTF-16 units). Difficulty can be beginner,
                intermediate or advanced. Add up to 10 topics per item or series. Missing topics are
                created automatically.
              </p>
              <p>
                To add chapters to an existing series, import standalone items first. You can
                generate audio later in the Editor.
              </p>
              <div class={styles.actions}>
                <button
                  class="ui-button ui-button--primary"
                  type="button"
                  disabled={locked()}
                  onClick={() => {
                    guide.close();
                    replace(example);
                  }}
                >
                  Load example
                </button>
                <button class="ui-button" type="button" onClick={() => guide.close()}>
                  Close
                </button>
              </div>
              <pre class={styles.example}>{example}</pre>
            </dialog>
            <JsonSource
              label="Items & Series JSON"
              load={loadFile}
              value={source()}
              change={change}
              locked={locked()}
              placeholder='{"items": [{"title": "Morning", "languageCode": "ko-KR", "text": "좋은 아침이에요."}]}'
            />
            <Show when={error() || bytes() > maxBytes}>
              <p role="alert" tabindex="-1" ref={(el) => queueMicrotask(() => el.focus())}>
                {error() || "Use at most 1,000,000 UTF-8 bytes."}
              </p>
            </Show>
            <Show
              when={problem()}
              fallback={
                <ImportFooter bytes={bytes()}>
                  <button
                    type="button"
                    class="ui-button ui-button--quiet"
                    disabled={busy() || !source()}
                    onClick={() => replace("")}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    class="ui-button ui-button--primary"
                    disabled={busy() || !source().trim() || bytes() > maxBytes}
                    onClick={start}
                  >
                    {busy() ? "Importing…" : "Import"}
                  </button>
                </ImportFooter>
              }
            >
              <p role="alert" tabindex="-1" ref={(el) => queueMicrotask(() => el.focus())}>
                {problem() === "unknown"
                  ? "The result is unknown. Recover with the original request within 24 hours."
                  : problem() === "expired"
                    ? "Recovery expired after 24 hours. We cannot confirm whether the import succeeded."
                    : "This request key belongs to a different import. We cannot confirm the result."}{" "}
                Check the Library before starting a new import to avoid duplicates.
              </p>
              <div class={styles.actions}>
                <Show when={problem() === "unknown"}>
                  <button class="ui-button ui-button--primary" type="button" onClick={recover}>
                    Recover import
                  </button>
                </Show>
                <button class="ui-button" type="button" onClick={release}>
                  Return to editing
                </button>
              </div>
            </Show>
          </>
        }
      >
        {(result) => (
          <>
            <h2 id="import-library" tabindex="-1" ref={(el) => queueMicrotask(() => el.focus())}>
              Import complete
            </h2>
            <dl class={styles.resultCounts}>
              <div>
                <dt>Standalone items</dt>
                <dd>{result().standaloneItemsCreated}</dd>
              </div>
              <div>
                <dt>Series</dt>
                <dd>{result().seriesCreated}</dd>
              </div>
              <div>
                <dt>Chapters</dt>
                <dd>{result().chaptersCreated}</dd>
              </div>
              <div>
                <dt>Topics created</dt>
                <dd>{result().topicsCreated}</dd>
              </div>
            </dl>
            <p>All items are drafts. Choose the matching language in the Library to find them.</p>
            <div class={styles.actions}>
              <a class="ui-button ui-button--primary" href="/library">
                Open Library
              </a>
              <button
                class="ui-button"
                type="button"
                onClick={() => {
                  setReceipt(undefined);
                  focusInput();
                }}
              >
                Import another file
              </button>
            </div>
          </>
        )}
      </Show>
    </section>
  );
}
