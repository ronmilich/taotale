import {
  ApiError,
  changePracticeSession,
  startPractice,
  type PracticeChange,
  type PracticeStart,
  type PracticeRating,
  type PracticeSessionSummary,
  type PracticeSession,
  type SessionMutation,
} from "../../api/client";

const storageKey = "taotale.practice.controller";
type Controller = { id: string; epoch: number; token: string };
let memory: Controller | undefined;

export function controllerFor(session: PracticeSessionSummary) {
  let current = memory;
  try {
    current ??=
      (JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as Controller | null) ?? undefined;
  } catch {
    // A different tab or unavailable storage requires explicit takeover.
  }
  if (
    current?.id === session.sessionId &&
    current.epoch === session.controllerEpoch &&
    typeof current.token === "string"
  )
    return current.token;
}

function rememberController(result: SessionMutation) {
  const { session, controllerToken } = result;
  if (!controllerToken) return;
  memory = { id: session.sessionId, epoch: session.controllerEpoch, token: controllerToken };
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(memory));
  } catch {
    // Keep control for this page lifetime.
  }
}

export type Intent = PracticeChange | { action: "start"; body: PracticeStart; key: string };
const pendingKey = "taotale.practice.pending";
let pending: Intent | null | undefined;
const actions: PracticeChange["action"][] = [
  "pause",
  "resume",
  "end",
  "close-results",
  "rate",
  "reveal",
  "undo",
  "takeover",
];
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function unresolved() {
  if (pending !== undefined) return pending;
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingKey) ?? "null") as Intent | null;
    if (!saved?.body || !uuid.test(saved.key)) return null;
    if (saved.action === "start")
      return saved.body.config && uuid.test(saved.body.sessionId) ? saved : null;
    if (
      actions.includes(saved.action) &&
      uuid.test(saved.id) &&
      Number.isSafeInteger(saved.body.expectedVersion)
    )
      return saved;
  } catch {
    // A fresh read and the server's version fence protect against lost local state.
  }
  return null;
}

function persist(intent: Intent | null) {
  pending = intent;
  try {
    if (intent) sessionStorage.setItem(pendingKey, JSON.stringify(intent));
    else sessionStorage.removeItem(pendingKey);
  } catch {
    // Still protect the current page when session storage is unavailable.
  }
}

export function command(
  session: PracticeSessionSummary,
  action: "resume" | "end" | "pause" | "takeover" | "close-results",
): PracticeChange {
  const id = session.sessionId;
  const key = crypto.randomUUID();
  const expectedVersion = session.version;
  if (action === "takeover")
    return {
      id,
      key,
      action,
      body: { expectedVersion, expectedControllerEpoch: session.controllerEpoch },
    };
  const controllerToken = controllerFor(session);
  if (!controllerToken) throw new Error("Session control changed.");
  return { id, key, action, body: { expectedVersion, controllerToken } };
}

export function assess(
  session: PracticeSession,
  choice: "reveal" | "undo" | PracticeRating,
): PracticeChange {
  const controllerToken = controllerFor(session);
  const attemptId = choice === "undo" ? session.undoAttemptId : session.currentAttempt?.attemptId;
  if (!controllerToken || !attemptId) throw new Error("Attempt unavailable.");
  const id = session.sessionId;
  const key = crypto.randomUUID();
  const body = { expectedVersion: session.version, controllerToken, attemptId };
  return choice === "reveal" || choice === "undo"
    ? { id, key, action: choice, body }
    : { id, key, action: "rate", body: { ...body, rating: choice } };
}

export async function submit(intent: Intent) {
  const previous = unresolved();
  if (previous && previous.key !== intent.key) throw new Error("Resolve the pending change first.");
  persist(intent);
  try {
    const result = await (intent.action === "start"
      ? startPractice(intent.body, intent.key)
      : changePracticeSession(intent));
    const id = intent.action === "start" ? intent.body.sessionId : intent.id;
    if (result.session.sessionId !== id || result.session.version < result.appliedVersion)
      throw new Error("Session response could not be verified.");
    rememberController(result);
    persist(null);
    return result.session;
  } catch (cause) {
    if (
      cause instanceof ApiError &&
      cause.status >= 400 &&
      cause.status < 500 &&
      cause.status !== 408
    )
      persist(null);
    throw cause;
  }
}

// A receipt identifies the original commit. After expiry only matching review
// evidence can confirm attribution. A newer version still fences the old write.
export function outcome(intent: PracticeChange, state: PracticeSession) {
  const evidence = state.reconciliation;
  const version = intent.body.expectedVersion + 1;
  if (state.sessionId !== intent.id || evidence?.mutationKey !== intent.key) return "unknown";
  if (
    intent.action === "takeover" &&
    state.controllerEpoch === intent.body.expectedControllerEpoch + 1 &&
    !controllerFor(state) &&
    evidence.appliedVersion === version
  )
    return "unknown"; // Explicit replay retrieves the newly issued token.
  if (evidence.appliedVersion === version) return "confirmed";
  if (intent.action === "rate" || intent.action === "undo") {
    const rating = intent.action === "rate" ? intent.body.rating : null;
    if (
      rating &&
      evidence.originalAttemptId === intent.body.attemptId &&
      evidence.originalRating === rating
    )
      return "confirmed";
    const correction = evidence.correction;
    if (
      correction?.version === version &&
      correction.attemptId === intent.body.attemptId &&
      correction.rating === rating
    )
      return "confirmed";
  }
  return state.version >= version ? "superseded" : "unknown";
}

export function reconcile(intent: PracticeChange, state: PracticeSession) {
  const result = outcome(intent, state);
  if (result !== "unknown" && unresolved()?.key === intent.key) persist(null);
  return result;
}
