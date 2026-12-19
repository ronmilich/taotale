import { Show } from "solid-js";
import type { VocabularyImportResult } from "../../api/client";
import styles from "./Import.module.css";

const syncLabels: Record<VocabularyImportResult["sync"]["state"], string> = {
  NOT_REQUIRED: "Synchronization not required",
  PENDING: "Synchronization queued",
  PROCESSING: "Synchronizing with Library items…",
  COMPLETED: "Synchronization complete",
  FAILED: "Synchronization failed",
};

export default function ImportResults(props: {
  receipt: VocabularyImportResult;
  languageName?: string;
  syncBusy: boolean;
  syncProblem: string;
  retry: () => void;
  refresh: () => void;
  startOver: () => void;
}) {
  const sync = () => props.receipt.sync;
  return (
    <section class={styles.content} aria-labelledby="import-results-title">
      <div>
        <h2 id="import-results-title" tabindex="-1" ref={(el) => queueMicrotask(() => el.focus())}>
          Vocabulary saved
        </h2>
        <Show when={props.languageName}>
          <p class={styles.current}>{props.languageName}</p>
        </Show>
      </div>
      <dl class={styles.resultCounts}>
        <div>
          <dt>Created</dt>
          <dd>{props.receipt.created}</dd>
        </div>
        <div>
          <dt>Updated</dt>
          <dd>{props.receipt.updated}</dd>
        </div>
        <div>
          <dt>Skipped</dt>
          <dd>{props.receipt.skipped}</dd>
        </div>
      </dl>
      <section class={styles.sync} aria-label="Library synchronization">
        <p role="status" class={styles.counts}>
          {syncLabels[sync().state]}
        </p>
        <Show when={sync().message}>
          <p>{sync().message}</p>
        </Show>
        <Show
          when={
            sync().processedNewWords !== undefined ||
            sync().matchingItems !== undefined ||
            sync().createdReferences !== undefined
          }
        >
          <dl class={styles.resultCounts}>
            <Show when={sync().processedNewWords !== undefined}>
              <div>
                <dt>New words processed</dt>
                <dd>{sync().processedNewWords}</dd>
              </div>
            </Show>
            <Show when={sync().matchingItems !== undefined}>
              <div>
                <dt>Matching Library items</dt>
                <dd>{sync().matchingItems}</dd>
              </div>
            </Show>
            <Show when={sync().createdReferences !== undefined}>
              <div>
                <dt>References created</dt>
                <dd>{sync().createdReferences}</dd>
              </div>
            </Show>
          </dl>
        </Show>
        <Show when={props.syncProblem}>
          <p role="alert">{props.syncProblem}</p>
          <button class="ui-button" type="button" onClick={() => props.refresh()}>
            Check synchronization
          </button>
        </Show>
        <Show when={sync().state === "FAILED" && sync().retryAvailable}>
          <button
            class="ui-button"
            type="button"
            disabled={props.syncBusy}
            onClick={() => props.retry()}
          >
            {props.syncBusy ? "Retrying synchronization…" : "Retry synchronization"}
          </button>
        </Show>
      </section>
      <div class={styles.actions}>
        <a
          class="ui-button ui-button--primary"
          href={`/vocabulary?languageCode=${props.receipt.languageCode}`}
        >
          View vocabulary
        </a>
        <button class="ui-button" type="button" onClick={() => props.startOver()}>
          Import another
        </button>
      </div>
    </section>
  );
}
