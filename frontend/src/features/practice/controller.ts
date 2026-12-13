import {
  changePracticeSession,
  takeOverPractice,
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

export function rememberController(result: SessionMutation) {
  const { session, controllerToken } = result;
  if (!controllerToken) return;
  memory = { id: session.sessionId, epoch: session.controllerEpoch, token: controllerToken };
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(memory));
  } catch {
    // Keep control for this page lifetime.
  }
}

// Called only after the learner explicitly agrees to transfer control.
export async function takeControl(session: PracticeSessionSummary) {
  const result = await takeOverPractice(
    session.sessionId,
    {
      expectedVersion: session.version,
      expectedControllerEpoch: session.controllerEpoch,
    },
    crypto.randomUUID(),
  );
  rememberController(result);
  return result.session;
}

export async function command(
  session: PracticeSessionSummary,
  action: "resume" | "end" | "pause",
): Promise<PracticeSession> {
  const controllerToken = controllerFor(session);
  if (!controllerToken) throw new Error("Session control changed.");
  const result = await changePracticeSession(
    session.sessionId,
    action,
    {
      expectedVersion: session.version,
      controllerToken,
    },
    crypto.randomUUID(),
  );
  return result.session;
}
