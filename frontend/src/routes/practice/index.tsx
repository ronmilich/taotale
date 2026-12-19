import { ArrowRight, CalendarDays, SlidersHorizontal } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  Show,
  createDeferred,
  createMemo,
  createSignal,
  createStore,
  onCleanup,
  onSettled,
} from "solid-js";
import {
  ApiError,
  practicePreview,
  practiceSummary,
  type PracticeConfig,
  type PracticeSessionSummary,
} from "../../api/client";
import { requestSignal } from "../../api/reactive";
import CustomFilters from "../../features/practice/CustomFilters";
import SetupOptions from "../../features/practice/SetupOptions";
import { command, controllerFor, submit, unresolved } from "../../features/practice/controller";
import {
  customFilters,
  initialFilters,
  readSettings,
  saveSettings,
  workflows,
  type Settings,
  type Workflow,
} from "../../features/practice/setup";
import styles from "../../features/practice/Practice.module.css";
import { useVocabularyChanges } from "../../features/vocabulary/words";
import { usePreferences } from "../../preferences/Preferences";
import type { Language } from "../../preferences/storage";

function retry(message: string, action: () => void) {
  return (
    <div class={styles.row} role="alert">
      {message}
      <button class="ui-button" type="button" onClick={action}>
        Retry
      </button>
    </div>
  );
}

export default function Practice() {
  const preferences = usePreferences();
  const navigate = useNavigate();
  const language = preferences.language;
  const languageName = (code: Language) =>
    preferences.languages()?.find((item) => item.code === code)?.displayName ?? code;
  const location = useLocation();
  const [workflow, setWorkflow] = createSignal<Workflow>(() =>
    location.query.mode === "custom" ? "CUSTOM" : "DAILY_REVIEW",
  );
  const custom = () => workflow() === "CUSTOM";
  const [setup, setSetup] = createStore(() => ({
    settings: readSettings(language(), workflow()),
    filters: initialFilters(),
  }));
  function changeSettings(patch: Partial<Settings>) {
    setSetup((draft) => {
      Object.assign(draft.settings, patch);
      saveSettings(language(), workflow(), draft.settings);
    });
  }
  const config = createMemo((): PracticeConfig | undefined => {
    const base = { languageCode: language(), ...setup.settings };
    if (!custom()) return { ...base, workflow: "DAILY_REVIEW" };
    const selection = customFilters(setup.filters);
    if (selection) return { ...base, workflow: "CUSTOM", filters: selection };
  });

  const [revision, setRevision] = createSignal(0);
  const reload = () => setRevision((value) => value + 1);
  const [busy, setBusy] = createSignal(false);
  const [notice, setNotice] = createSignal("");
  const [uncertain, setUncertain] = createSignal(() => unresolved());
  const pendingStart = () => {
    const intent = uncertain();
    return intent?.action === "start" ? intent.body : undefined;
  };
  const pendingChange = () => {
    const intent = uncertain();
    return intent && intent.action !== "start" ? intent.id : undefined;
  };
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  useVocabularyChanges((code) => {
    if (code === language()) reload();
  });
  onSettled(() => {
    function refreshOnFocus() {
      if (!busy()) reload();
    }
    window.addEventListener("focus", refreshOnFocus);
    return () => window.removeEventListener("focus", refreshOnFocus);
  });

  const summaryInput = createMemo(() => ({
    language: language(),
    direction: setup.settings.direction,
    revision: revision(),
  }));
  const summaryResult = createDeferred(
    () => {
      const input = summaryInput();
      return practiceSummary(input.language, input.direction, requestSignal(15_000)).then(
        (data) => ({ input, data }),
        () => ({ input, data: null }),
      );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  // Only a response for the exact current request can authorize a Start.
  const summary = () =>
    summaryResult()?.input === summaryInput() ? summaryResult()?.data : undefined;
  const unfinished = () => summary()?.unfinishedSession;
  const previewInput = createMemo(() => ({ config: config(), revision: revision() }));
  const previewResult = createDeferred(
    () => {
      const input = previewInput();
      if (input.config?.workflow !== "CUSTOM") return;
      return practicePreview(input.config, requestSignal(15_000)).then(
        (data) => ({ input, data }),
        () => ({ input, data: null }),
      );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  const preview = () =>
    previewResult()?.input === previewInput() ? previewResult()?.data : undefined;
  const planned = () => {
    const daily = summary();
    if (!daily || !config()) return 0;
    if (custom()) return preview()?.plannedInitialSize ?? 0;
    const available = daily.dueCards + daily.eligibleNewCards;
    return setup.settings.size === "ALL"
      ? available
      : Math.min(available, Number(setup.settings.size));
  };

  function enter(session: PracticeSessionSummary) {
    if (!disposed) navigate(`/practice/${session.sessionId}`);
  }

  const canStart = () =>
    !busy() && !uncertain() && !unfinished() && planned() > 0 && !!preferences.languages()?.length;
  async function start() {
    if (busy()) return;
    let intent = uncertain();
    if (intent && intent.action !== "start") return;
    if (!intent) {
      const value = config();
      if (!value || !canStart()) return;
      intent = {
        action: "start",
        body: { sessionId: crypto.randomUUID(), config: value },
        key: crypto.randomUUID(),
      };
    }
    setBusy(true);
    setNotice("");
    try {
      const session = await submit(intent);
      setUncertain(null);
      enter(session);
    } catch (error) {
      if (error instanceof ApiError && !unresolved()) {
        setUncertain(null);
        setNotice(
          error.code === "NO_ELIGIBLE_CARDS"
            ? "The selection changed. Check the updated counts."
            : error.message,
        );
        reload();
      } else {
        setUncertain(intent);
      }
    } finally {
      setBusy(false);
    }
  }

  async function manage(session: PracticeSessionSummary, action: "resume" | "end") {
    if (busy() || uncertain()) return;
    const transfer = !controllerFor(session);
    if (
      transfer &&
      !window.confirm("Take control of this session here? Other tabs will lose control.")
    )
      return;
    if (
      action === "end" &&
      !window.confirm(
        "Permanently end this session? Your ratings will be kept, but you cannot resume.",
      )
    )
      return;
    setBusy(true);
    setNotice("");
    try {
      const current = transfer ? await submit(command(session, "takeover")) : session;
      enter(
        action === "end" || current.status === "PAUSED"
          ? await submit(command(current, action))
          : current,
      );
    } catch {
      if (unresolved()) {
        setUncertain(unresolved());
        enter(session);
        return;
      }
      setNotice("Could not confirm the session change. Check the latest progress and try again.");
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class={styles.page}>
      <Title>Practice · TaoTale</Title>
      <header class={styles.row}>
        <div>
          <p class="ui-label--section">{languageName(language())}</p>
          <h1>Practice</h1>
        </div>
        <div class={styles.switcher} role="group" aria-label="Practice mode">
          <button
            class="ui-button ui-button--quiet ui-button--toggle"
            type="button"
            aria-pressed={custom() ? "false" : "true"}
            onClick={() => setWorkflow("DAILY_REVIEW")}
          >
            <CalendarDays size={18} aria-hidden="true" />
            Daily Review
          </button>
          <button
            class="ui-button ui-button--quiet ui-button--toggle"
            type="button"
            aria-pressed={custom() ? "true" : "false"}
            onClick={() => setWorkflow("CUSTOM")}
          >
            <SlidersHorizontal size={18} aria-hidden="true" />
            Custom Practice
          </button>
        </div>
      </header>
      <Show when={preferences.languageError()}>
        {retry("Could not load learning languages.", preferences.retryLanguages)}
      </Show>
      <Show when={preferences.languages()?.length === 0}>
        <p>No learning languages are enabled.</p>
      </Show>
      <Show when={notice()}>
        <p role="status">{notice()}</p>
      </Show>
      <Show when={pendingChange()}>
        {(id) => (
          <p role="alert">
            A session change needs confirmation. <a href={`/practice/${id()}`}>Check session</a>
          </p>
        )}
      </Show>
      <Show when={pendingStart()}>
        {(intent) => (
          <div role="alert" class={[styles.panel, styles.row]}>
            Could not confirm starting {languageName(intent().config.languageCode)} ·{" "}
            {workflows[intent().config.workflow]}. Retry the original request to check its outcome.
            <button class="ui-button" type="button" disabled={busy()} onClick={() => void start()}>
              Retry start
            </button>
          </div>
        )}
      </Show>
      <Show when={unfinished()}>
        {(session) => (
          <section
            class={[styles.panel, styles.resume, styles.row]}
            aria-label="Unfinished session"
          >
            <div>
              <p class="ui-label--section">
                Unfinished session · {session().status === "PAUSED" ? "Paused" : "Active"}
              </p>
              <h2>
                {languageName(session().languageCode)} · {workflows[session().workflow]}
              </h2>
              <p>
                {session().progress.ratedInitial} of {session().progress.initialSize} initial cards
                rated · {session().progress.pendingRetries} pending retries
              </p>
            </div>
            <div class={styles.actions}>
              <button
                type="button"
                class="ui-button ui-button--primary"
                disabled={busy() || !!uncertain()}
                onClick={() => void manage(session(), "resume")}
              >
                Resume
              </button>
              <button
                type="button"
                class="ui-button ui-button--danger"
                disabled={busy() || !!uncertain()}
                onClick={() => void manage(session(), "end")}
              >
                End session
              </button>
            </div>
          </section>
        )}
      </Show>
      <section class={styles.panel} aria-label={workflows[workflow()] + " setup"}>
        <div class={styles.summary} aria-live="polite">
          <Show when={summary() === undefined}>
            <p role="status">Loading practice summary…</p>
          </Show>
          <Show when={summary() === null}>
            {retry("Could not load the practice summary.", reload)}
          </Show>
          <Show when={summary()}>
            {(daily) => (
              <>
                <Show
                  when={custom()}
                  fallback={
                    <>
                      <div>
                        <strong>{daily().dueCards}</strong>Due cards
                      </div>
                      <div>
                        <strong>{daily().eligibleNewCards}</strong>Eligible new cards
                      </div>
                    </>
                  }
                >
                  <Show when={!config()}>
                    <p>Check your filters to see the preview.</p>
                  </Show>
                  <Show when={config() && preview() === undefined}>
                    <p role="status">Loading preview…</p>
                  </Show>
                  <Show when={preview() === null}>
                    {retry("Could not load the preview.", reload)}
                  </Show>
                  <Show when={preview()}>
                    {(counts) => (
                      <>
                        <div>
                          <strong>{counts().matchingEntries}</strong>Matching entries
                        </div>
                        <div>
                          <strong>{counts().eligibleCards}</strong>Eligible cards
                        </div>
                      </>
                    )}
                  </Show>
                </Show>
                <Show when={!custom() || preview()}>
                  <div>
                    <strong>{planned()}</strong>Cards in session
                  </div>
                </Show>
              </>
            )}
          </Show>
        </div>
        <Show when={custom()}>
          <CustomFilters
            language={language()}
            value={setup.filters}
            invalid={!config()}
            change={(patch) =>
              setSetup((draft) => {
                Object.assign(draft.filters, patch);
              })
            }
          />
        </Show>
        <SetupOptions settings={setup.settings} change={changeSettings} />
        <footer class={styles.row}>
          <div class={styles.hint} role="status">
            <Show when={summary() && (!custom() || preview())}>
              <Show
                when={summary()?.usableEntries}
                fallback={
                  <>
                    No usable vocabulary. <a href="/vocabulary">Add a word with a meaning</a> to
                    practice.
                  </>
                }
              >
                <Show
                  when={planned()}
                  fallback={
                    custom()
                      ? "No cards match these filters."
                      : "No eligible reviews right now. Try Custom Practice."
                  }
                >
                  {unfinished()
                    ? "Resume or end your unfinished session first."
                    : custom()
                      ? "Each card direction counts separately."
                      : "Due cards come first, followed by new cards."}
                </Show>
              </Show>
            </Show>
          </div>
          <button
            type="button"
            class="ui-button ui-button--primary"
            disabled={!canStart()}
            onClick={() => void start()}
          >
            Start {workflows[workflow()]} <ArrowRight size={18} aria-hidden="true" />
          </button>
        </footer>
      </section>
    </div>
  );
}
