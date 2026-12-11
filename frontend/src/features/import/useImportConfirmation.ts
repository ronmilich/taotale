import { createSignal, onCleanup } from "solid-js";
import {
  ApiError,
  confirmVocabularyImport,
  retryVocabularyImportSync,
  type VocabularyImportConfirmRequest,
  type VocabularyImportResult,
} from "../../api/client";

type Intent = {
  key: string;
  body: string;
  language: VocabularyImportConfirmRequest["languageCode"];
};
type ConfirmProblem = { kind: "unknown" } | { kind: "rejected" | "conflict"; error: ApiError };

export function useImportConfirmation(onSaved: (receipt: VocabularyImportResult) => void) {
  const [saving, setSaving] = createSignal(false);
  const [problem, setProblem] = createSignal<ConfirmProblem>();
  const [receipt, setReceipt] = createSignal<VocabularyImportResult>();
  const [syncBusy, setSyncBusy] = createSignal(false);
  const [syncProblem, setSyncProblem] = createSignal("");
  let intent: Intent | undefined;
  let request: AbortController | undefined;
  let poll: number | undefined;

  function reset() {
    request?.abort();
    request = undefined;
    window.clearTimeout(poll);
    intent = undefined;
    setSaving(false);
    setProblem(undefined);
    setReceipt(undefined);
    setSyncBusy(false);
    setSyncProblem("");
  }
  onCleanup(() => {
    request?.abort();
    request = undefined;
    window.clearTimeout(poll);
  });

  function scheduleStatus(result: VocabularyImportResult) {
    if (result.sync.state === "PENDING" || result.sync.state === "PROCESSING") {
      poll = window.setTimeout(() => void checkSync(false), 1000);
    }
  }

  async function send(current: Intent) {
    const active = new AbortController();
    request = active;
    setSaving(true);
    setProblem(undefined);
    let result: VocabularyImportResult;
    try {
      result = checkedReceipt(
        await confirmVocabularyImport(current.body, current.key, deadline(active)),
        current.language,
      );
    } catch (cause) {
      if (request !== active) return;
      request = undefined;
      setSaving(false);
      if (cause instanceof ApiError && [400, 403, 409, 413, 415].includes(cause.status)) {
        intent = undefined;
        setProblem({ kind: cause.status === 409 ? "conflict" : "rejected", error: cause });
      } else {
        setProblem({ kind: "unknown" });
      }
      return;
    }
    if (request !== active) return;
    request = undefined;
    setSaving(false);
    setReceipt(result);
    scheduleStatus(result);
    onSaved(result);
  }

  function confirm(body: VocabularyImportConfirmRequest) {
    if (request || intent || problem()?.kind === "conflict") return;
    intent = { key: crypto.randomUUID(), body: JSON.stringify(body), language: body.languageCode };
    void send(intent);
  }

  function recover() {
    if (!request && intent && problem()?.kind === "unknown") void send(intent);
  }

  async function checkSync(retry: boolean) {
    const current = receipt();
    const savedIntent = intent;
    if (!current || !savedIntent || request || (retry && !current.sync.retryAvailable)) return;
    window.clearTimeout(poll);
    const active = new AbortController();
    request = active;
    if (retry) setSyncBusy(true);
    setSyncProblem("");
    try {
      const result = checkedReceipt(
        await (retry
          ? retryVocabularyImportSync(current.importId, deadline(active))
          : confirmVocabularyImport(savedIntent.body, savedIntent.key, deadline(active))),
        current.languageCode,
      );
      if (request !== active) return;
      if (result.importId !== current.importId) throw new Error("Unexpected import ID.");
      setReceipt(result);
      scheduleStatus(result);
    } catch {
      if (request === active)
        setSyncProblem(
          retry
            ? "Could not verify the synchronization retry."
            : "Could not refresh synchronization status.",
        );
    } finally {
      if (request === active) {
        setSyncBusy(false);
        request = undefined;
      }
    }
  }

  return {
    saving,
    problem,
    receipt,
    syncBusy,
    syncProblem,
    reset,
    confirm,
    recover,
    checkSync,
    clearProblem: () => setProblem(undefined),
  };
}

function deadline(controller: AbortController) {
  return AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
}

function checkedReceipt(receipt: VocabularyImportResult, language: Intent["language"]) {
  if (
    typeof receipt?.importId !== "string" ||
    receipt.languageCode !== language ||
    ![receipt.created, receipt.updated, receipt.skipped].every(
      (value) => Number.isInteger(value) && value >= 0,
    ) ||
    !["PENDING", "PROCESSING", "COMPLETED", "FAILED", "NOT_REQUIRED"].includes(receipt.sync?.state)
  ) {
    throw new Error("TaoTale returned an incomplete import receipt.");
  }
  return receipt;
}
