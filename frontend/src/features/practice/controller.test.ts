import { expect, it } from "vitest";
import type { PracticeChange, PracticeSession } from "../../api/client";
import { outcome } from "./controller";

const rate: PracticeChange = {
  action: "rate",
  id: "session",
  key: "key",
  body: {
    attemptId: "attempt",
    expectedVersion: 12,
    rating: "GOOD",
    controllerToken: "controller",
  },
};
function state(evidence: Partial<NonNullable<PracticeSession["reconciliation"]>>, version = 13) {
  return {
    sessionId: "session",
    version,
    reconciliation: { mutationKey: "key", appliedVersion: null, ...evidence },
  } as PracticeSession;
}

it("requires a matching receipt or review after an uncertain rating", () => {
  expect(outcome(rate, state({}, 12))).toBe("unknown");
  expect(outcome(rate, state({ appliedVersion: 13 }, 15))).toBe("confirmed");
  expect(outcome(rate, state({ appliedVersion: 13, mutationKey: "other" }))).toBe("unknown");
  expect(outcome(rate, state({ appliedVersion: 14 }, 15))).toBe("superseded");
  expect(outcome(rate, state({ originalAttemptId: "attempt", originalRating: "GOOD" }))).toBe(
    "confirmed",
  );
  expect(outcome(rate, state({ originalAttemptId: "other", originalRating: "GOOD" }))).toBe(
    "superseded",
  );
  expect(outcome(rate, state({ originalAttemptId: "attempt", originalRating: "HARD" }))).toBe(
    "superseded",
  );
});

it("distinguishes an expired Undo receipt from a re-rating of the same attempt", () => {
  const undo: PracticeChange = {
    action: "undo",
    id: rate.id,
    key: rate.key,
    body: { attemptId: "attempt", expectedVersion: 12, controllerToken: "controller" },
  };
  const correction = { attemptId: "attempt", version: 13, rating: null };
  expect(outcome(undo, state({ correction }, 14))).toBe("confirmed");
  expect(outcome(undo, state({ correction: { ...correction, version: 12 } }))).toBe("superseded");
  expect(outcome(rate, state({ correction }))).toBe("superseded");
  expect(outcome(rate, state({ correction: { ...correction, rating: "GOOD" } }))).toBe("confirmed");
});
