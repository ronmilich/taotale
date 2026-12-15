import { createSignal, onCleanup, onSettled } from "solid-js";
import { ApiError, getPracticeSession, type PracticeSession } from "../../api/client";
import { useVocabularyChanges } from "../vocabulary/words";
import { reconcile, submit, unresolved, type Intent } from "./controller";

export function createSession(
  id: () => string,
  entered: (session: PracticeSession, action: Intent["action"]) => void,
) {
  const [state, setState] = createSignal<PracticeSession>();
  const [notice, setNotice] = createSignal("");
  const [readFailed, setReadFailed] = createSignal(false);
  const [retry, setRetry] = createSignal<Intent>();
  const [rejected, setRejected] = createSignal<Intent>();
  const [sending, setSending] = createSignal<Intent>();
  const [checking, setChecking] = createSignal(false);
  const blocked = () => !!sending() || checking() || readFailed() || !!retry();
  let writing = false;
  let disposed = false;
  let read: AbortController | undefined;

  async function load(background = false) {
    if (writing || disposed) return;
    const intent = unresolved();
    if (intent && (intent.action === "start" || intent.id !== id())) {
      setRetry(intent);
      return;
    }
    read?.abort();
    const request = new AbortController();
    read = request;
    if (!background) setChecking(true);
    try {
      const session = await getPracticeSession(
        id(),
        AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
        intent?.key,
      );
      if (request.signal.aborted) return;
      const changed = state()?.version !== session.version;
      if (changed) setRejected(undefined);
      setState(session);
      setReadFailed(false);
      if (intent) {
        const result = reconcile(intent, session);
        setRetry(result === "unknown" ? intent : undefined);
        if (result === "confirmed") {
          setNotice("Change confirmed. Showing the latest session.");
          entered(session, intent.action);
        } else if (result === "superseded") {
          setNotice(
            "The session changed elsewhere. The previous request could not be verified. Check the latest progress before continuing.",
          );
        }
      } else if (background && changed) {
        setNotice("This session changed elsewhere. Showing the latest progress.");
      }
    } catch {
      if (!request.signal.aborted) {
        setReadFailed(true);
        if (intent) setRetry(intent);
      }
    } finally {
      if (!request.signal.aborted) setChecking(false);
    }
  }

  async function send(intent: Intent) {
    if (disposed || writing || checking()) return;
    writing = true;
    read?.abort();
    setSending(intent);
    setNotice("");
    setRetry(undefined);
    setRejected(undefined);
    try {
      const session = await submit(intent);
      if (disposed) return;
      setReadFailed(false);
      if (session.sessionId === id()) setState(session);
      entered(session, intent.action);
    } catch (cause) {
      if (disposed) return;
      if (unresolved()) {
        setRetry(intent);
      } else if (cause instanceof ApiError) {
        if (["CLOCK_ROLLBACK", "SCHEDULER_STATE_INVALID"].includes(cause.code)) {
          setNotice(cause.message + " The change was not saved.");
          setRejected(intent);
        } else {
          setNotice(
            cause.code === "VOCABULARY_CHANGED"
              ? "Vocabulary changed. The affected card is no longer available."
              : cause.code === "NO_ELIGIBLE_CARDS"
                ? "No eligible Daily cards remain."
                : "The session changed. Check the latest progress before continuing.",
          );
          writing = false;
          await load();
        }
      }
    } finally {
      writing = false;
      setSending(undefined);
    }
  }

  function refresh() {
    if (!blocked()) void load(true);
  }
  useVocabularyChanges((language) => {
    if (state()?.languageCode === language) refresh();
  });
  onSettled(() => {
    void load();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  });
  onCleanup(() => {
    disposed = true;
    read?.abort();
  });
  return { state, notice, blocked, retry, rejected, checking, readFailed, sending, send, load };
}
