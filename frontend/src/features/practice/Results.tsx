import { For, Show, createMemo, createSignal, createStore, onCleanup } from "solid-js";
import {
  ApiError,
  getPracticeResults,
  practiceSummary,
  type PracticeConfig,
  type PracticeResults,
  type PracticeSession,
} from "../../api/client";
import { requestSignal } from "../../api/reactive";
import { UndoButton } from "./Flashcard";
import { directions, readSettings } from "./setup";
import styles from "./Practice.module.css";

const outcomes = {
  UNRESOLVED: "Unresolved",
  RECOVERED: "Recovered",
  INITIAL_HARD: "Initially Hard",
};
const labels = { again: "Again", hard: "Hard", good: "Good", easy: "Easy" };
const direction = (value: PracticeConfig["direction"]) =>
  directions.find((d) => d.value === value)?.label;
function percentage(count: number, total: number) {
  return total ? Math.round((count * 1000) / total) / 10 + "%" : "N/A";
}

function Metric(props: { label: string; count: number; total: number }) {
  return (
    <div>
      <dt>{props.label}</dt>
      <dd>
        <strong>{percentage(props.count, props.total)}</strong> {props.count} of {props.total}
      </dd>
    </div>
  );
}

function Summary(props: { data: PracticeResults }) {
  const data = () => props.data;
  const progress = () => data().session.progress;
  return (
    <section class={styles.panel} aria-label="Recall summary">
      <dl class={styles.metrics}>
        <Metric
          label="First-attempt success"
          count={data().firstSuccesses}
          total={progress().ratedInitial}
        />
        <Metric
          label="First-attempt failure"
          count={data().firstFailures}
          total={progress().ratedInitial}
        />
        <Metric label="Short-term recovery" count={data().recovered} total={data().firstFailures} />
        <Metric
          label="Final recall success"
          count={data().finalSuccesses}
          total={progress().ratedInitial}
        />
      </dl>
      <div>
        <h2>Initial ratings</h2>
        <dl class={styles.distribution}>
          <For each={Object.keys(labels) as (keyof typeof labels)[]}>
            {(key) => (
              <Metric
                label={labels[key]}
                count={data().initialRatings[key]}
                total={progress().ratedInitial}
              />
            )}
          </For>
        </dl>
      </div>
      <div class={styles.hint}>
        <p>
          Total rated attempts {data().totalRatedAttempts} · Retries {progress().ratedRetries}
        </p>
        <p>
          Untested {data().untestedInitial} · Excluded initial cards {progress().excludedInitial} ·
          Excluded retries {progress().excludedRetries}
        </p>
      </div>
    </section>
  );
}

function Difficult(props: { data: PracticeResults; refresh: () => void }) {
  const [page, setPage] = createStore(() => ({
    cards: [...props.data.difficultCards],
    cursor: props.data.nextCursor,
  }));
  const [expanded, setExpanded] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  async function expand() {
    setExpanded(true);
    setLoading(true);
    setFailed(false);
    let cursor = page.cursor;
    try {
      while (cursor) {
        const next = await getPracticeResults(
          props.data.session.sessionId,
          AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
          cursor,
        );
        if (controller.signal.aborted) return;
        if (next.session.version !== props.data.session.version) {
          props.refresh();
          return;
        }
        cursor = next.nextCursor;
        setPage((draft) => {
          draft.cards.push(...next.difficultCards);
          draft.cursor = next.nextCursor;
        });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 409) props.refresh();
      else setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <section class={styles.panel} aria-label="Difficult cards">
      <div class={styles.row}>
        <h2>Difficult cards ({props.data.difficultTotal})</h2>
        <Show when={props.data.difficultTotal > 5}>
          <button
            type="button"
            class="ui-button"
            aria-expanded={expanded() ? "true" : "false"}
            disabled={loading()}
            onClick={() => (expanded() && !failed() ? setExpanded(false) : void expand())}
          >
            {loading()
              ? "Loading…"
              : failed()
                ? "Retry remaining cards"
                : expanded()
                  ? "Show fewer"
                  : "Show all"}
          </button>
        </Show>
      </div>
      <Show when={failed()}>
        <p role="alert">Could not load the remaining cards.</p>
      </Show>
      <ol class={styles.difficult}>
        <For each={expanded() ? page.cards : page.cards.slice(0, props.data.difficultCards.length)}>
          {(card) => (
            <li>
              <div>
                <strong lang={props.data.session.languageCode}>{card.word}</strong> {card.reading}
                <p>{card.meaning}</p>
              </div>
              <div>
                <p>
                  {direction(card.direction)} · {outcomes[card.outcome]}
                </p>
                <p class={styles.hint}>
                  Again × {card.againCount} · Hard × {card.hardCount}
                </p>
              </div>
            </li>
          )}
        </For>
      </ol>
    </section>
  );
}

export default function Results(props: {
  session: PracticeSession;
  language: string;
  disabled: boolean;
  undo?: () => void;
  start: (config: PracticeConfig) => void;
  custom: () => void;
  refresh: () => void;
}) {
  const [revision, setRevision] = createSignal(0);
  // Focus and vocabulary changes refresh the session and Daily workload.
  // Keep expanded history in place as long as the result version is unchanged.
  const version = createMemo(() => props.session.version);
  const id = createMemo(() => props.session.sessionId);
  const results = createMemo(
    () => {
      revision();
      const expected = version();
      return getPracticeResults(id(), requestSignal(15_000)).then(
        (data) => (data.session.version === expected ? data : null),
        () => null,
      );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  const daily = createMemo(
    () => {
      const languageCode = props.session.languageCode;
      const config = {
        workflow: "DAILY_REVIEW" as const,
        languageCode,
        ...readSettings(languageCode, "DAILY_REVIEW"),
      };
      return practiceSummary(languageCode, config.direction, requestSignal(15000)).then(
        (summary) =>
          !summary.unfinishedSession && summary.dueCards + summary.eligibleNewCards > 0
            ? config
            : false,
        () => null,
      );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  return (
    <>
      <header class={styles.row}>
        <div>
          <p class="ui-label--section">
            {props.language} · {direction(props.session.direction)}
          </p>
          <h1 aria-live="polite">
            {props.session.status === "COMPLETED" ? "Completed" : "Ended early"}
          </h1>
          <p>
            {props.session.progress.ratedInitial} of {props.session.progress.initialSize} initial
            cards rated
          </p>
        </div>
        <Show when={props.undo}>
          {(undo) => <UndoButton disabled={props.disabled} undo={() => undo()()} />}
        </Show>
      </header>
      <Show when={results() === undefined}>
        <p role="status">Loading results…</p>
      </Show>
      <Show when={results() === null || daily() === null}>
        <div role="alert" class={styles.row}>
          {results() === null
            ? "Could not load current results."
            : "Could not check Daily availability."}
          <button
            type="button"
            class="ui-button"
            onClick={() => {
              props.refresh();
              if (results() === null) setRevision((value) => value + 1);
            }}
          >
            Retry
          </button>
        </div>
      </Show>
      <Show when={results()} keyed>
        {(data) => <Summary data={data} />}
      </Show>
      <div class={styles.actions}>
        <Show when={daily()}>
          {(config) => (
            <button
              type="button"
              class="ui-button ui-button--primary"
              disabled={props.disabled}
              onClick={() => props.start(config())}
            >
              Continue Daily Review
            </button>
          )}
        </Show>
        <button
          type="button"
          class="ui-button"
          disabled={props.disabled}
          onClick={() => props.custom()}
        >
          Custom Practice
        </button>
        <a class="ui-button ui-button--quiet" href="/practice">
          Back to Practice
        </a>
      </div>
      <Show when={results()} keyed>
        {(data) => (
          <Show when={data.difficultTotal}>
            <Difficult data={data} refresh={props.refresh} />
          </Show>
        )}
      </Show>
    </>
  );
}
