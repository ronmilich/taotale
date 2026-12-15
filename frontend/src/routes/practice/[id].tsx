import { Title } from "@solidjs/meta";
import { useBeforeLeave, useNavigate, type RouteProps } from "@solidjs/router";
import { Show, createEffect } from "solid-js";
import type { PracticeSession } from "../../api/client";
import { assess, command, controllerFor } from "../../features/practice/controller";
import Flashcard, { shortcut, type Assessment } from "../../features/practice/Flashcard";
import Results from "../../features/practice/Results";
import { createSession } from "../../features/practice/session";
import { workflows } from "../../features/practice/setup";
import styles from "../../features/practice/Practice.module.css";
import { usePreferences } from "../../preferences/Preferences";

export default function Session(props: RouteProps<"/practice/:id">) {
  return (
    <Show when={props.params.id} keyed>
      {(id) => <Workspace id={id} />}
    </Show>
  );
}

function Workspace(props: { id: string }) {
  const preferences = usePreferences();
  const navigate = useNavigate();
  let surface!: HTMLDivElement;
  let dialog!: HTMLDialogElement;
  let leaving = false;
  let exit: (() => void) | undefined;

  function leave(to: string) {
    leaving = true;
    navigate(to);
  }
  const model = createSession(
    () => props.id,
    (session, action) => {
      if (action === "start") leave(`/practice/${session.sessionId}`);
      else if (action === "pause" && session.status === "PAUSED") {
        if (exit) exit();
        else leave("/practice");
      } else if (action === "close-results" && !session.undoAttemptId) exit?.();
    },
  );
  const { state, blocked, retry, sending, send, load } = model;
  const controlled = () => {
    const session = state();
    return !!session && !!controllerFor(session);
  };
  const pendingHere = () => {
    const intent = retry();
    return intent && (intent.action === "start" || intent.id === props.id);
  };
  const terminal = () => state()?.status === "COMPLETED" || state()?.status === "ENDED_EARLY";
  const canUndo = () => !!state()?.undoAttemptId && controlled() && state()?.status !== "PAUSED";
  const language = (session: PracticeSession) =>
    (preferences.languages()?.find((item) => item.code === session.languageCode)?.displayName ??
      session.languageCode) +
    " · " +
    workflows[session.workflow];

  function assessCard(choice: Assessment) {
    const session = state();
    if (!session || blocked() || !controlled() || dialog.open) return;
    if (
      choice === "undo"
        ? !canUndo()
        : session.status !== "ACTIVE" ||
          session.currentAttempt?.phase !== (choice === "reveal" ? "PROMPT" : "REVEALED")
    )
      return;
    void send(assess(session, choice));
  }
  function keydown(event: KeyboardEvent) {
    const choice = shortcut(event);
    if (!choice || (terminal() && choice !== "undo")) return;
    event.preventDefault();
    assessCard(choice);
  }
  function end(action: "pause" | "end") {
    dialog.close();
    if (action === "end") exit = undefined;
    const session = state();
    if (session?.status === "ACTIVE" && controlled() && !blocked())
      void send(command(session, action));
  }
  useBeforeLeave((event) => {
    if (leaving || event.to === "#main" || event.to === event.from.pathname + "#main") return;
    const session = state();
    if (sending() || model.checking() || (retry() && state())) {
      event.preventDefault();
      return;
    }
    if (!session || !controlled()) return;
    if (session.status === "ACTIVE" || (terminal() && canUndo())) {
      event.preventDefault();
      exit = () => event.retry(true);
      if (terminal()) void send(command(session, "close-results"));
      else if (!dialog.open) dialog.showModal();
    }
  });
  createEffect(
    () => [state()?.version, retry(), model.readFailed(), model.rejected()] as const,
    ([version, pending, failed, rejected], previous) => {
      if (!version) return;
      if (dialog.open) {
        if (!failed && controlled() && !terminal() && previous?.[0] === version) return;
        dialog.close();
        exit = undefined;
      }
      if (previous?.[0] === version && !pending && !failed && !rejected) return;
      surface.focus({ preventScroll: true });
      if (terminal() || pending || failed || rejected) surface.scrollIntoView({ block: "nearest" });
    },
  );
  return (
    <div
      class={[styles.page, styles.surface]}
      ref={surface}
      role="region"
      aria-label="Practice session"
      tabindex={-1}
      onKeyDown={keydown}
    >
      <Title>{terminal() ? "Practice results" : "Practice session"} · TaoTale</Title>
      <div
        role="status"
        class={styles.live}
        data-busy={state() && (sending() || model.checking()) ? "true" : undefined}
      >
        {sending() ? "Saving…" : model.checking() ? "Checking session…" : model.notice()}
        <Show when={model.rejected()}>
          {(intent) => (
            <button
              type="button"
              class="ui-button"
              disabled={blocked()}
              onClick={() => void send(intent())}
            >
              Retry {intent().action === "rate" ? "rating" : "change"}
            </button>
          )}
        </Show>
      </div>
      <Show when={model.readFailed()}>
        <div role="alert" class={styles.row}>
          Could not load the latest session.
          <button
            class="ui-button"
            type="button"
            disabled={model.checking()}
            onClick={() => void load()}
          >
            Reload session
          </button>
          <Show when={!state()}>
            <a href="/practice">Back to Practice</a>
          </Show>
        </div>
      </Show>
      <Show when={retry()}>
        {(intent) => (
          <div role="alert" class={[styles.panel, styles.row]}>
            <Show
              when={pendingHere()}
              fallback={<a href="/practice">Check the other pending session in Practice</a>}
            >
              This change could not be confirmed. Retry the original request to recover it.
              <div class={styles.actions}>
                <Show when={intent().action !== "start"}>
                  <button
                    type="button"
                    class="ui-button"
                    disabled={model.checking()}
                    onClick={() => void load()}
                  >
                    Check status
                  </button>
                </Show>
                <button
                  type="button"
                  class="ui-button ui-button--primary"
                  disabled={model.checking()}
                  onClick={() => void send(intent())}
                >
                  Retry {intent().action === "rate" ? "rating" : intent().action}
                </button>
              </div>
            </Show>
          </div>
        )}
      </Show>
      <Show when={state()}>
        {(session) => (
          <>
            <Show when={session().progress.excludedInitial || session().progress.excludedRetries}>
              <p role="status">
                Vocabulary changed. Excluded initial cards {session().progress.excludedInitial} ·
                Excluded retries {session().progress.excludedRetries}
              </p>
            </Show>
            <Show
              when={terminal()}
              fallback={
                <Show
                  when={controlled() && session().status === "ACTIVE" && session().currentAttempt}
                  fallback={
                    <section class={styles.panel}>
                      <h1>{language(session())}</h1>
                      <Show
                        when={controlled()}
                        fallback={
                          <>
                            <p>
                              This tab does not control the session. Taking control disables changes
                              from the other tab.
                            </p>
                            <button
                              type="button"
                              class="ui-button"
                              disabled={blocked()}
                              onClick={() => {
                                if (
                                  window.confirm("Take control here? Other tabs will lose control.")
                                )
                                  void send(command(session(), "takeover"));
                              }}
                            >
                              Take control
                            </button>
                          </>
                        }
                      >
                        <p>Session paused</p>
                        <button
                          type="button"
                          class="ui-button"
                          disabled={blocked()}
                          onClick={() => void send(command(session(), "resume"))}
                        >
                          Resume
                        </button>
                      </Show>
                      <a href="/practice">Back to Practice</a>
                    </section>
                  }
                >
                  <Flashcard
                    session={session()}
                    language={language(session())}
                    disabled={blocked()}
                    revealing={sending()?.action === "reveal" || retry()?.action === "reveal"}
                    assess={assessCard}
                    end={() => {
                      exit = undefined;
                      dialog.showModal();
                    }}
                  />
                </Show>
              }
            >
              <Results
                session={session()}
                language={language(session())}
                disabled={blocked()}
                undo={canUndo() ? () => assessCard("undo") : undefined}
                refresh={() => void load()}
                custom={() => {
                  preferences.changeLanguage(session().languageCode);
                  navigate("/practice?mode=custom");
                }}
                start={(config) =>
                  void send({
                    action: "start",
                    key: crypto.randomUUID(),
                    body: { sessionId: crypto.randomUUID(), config },
                  })
                }
              />
            </Show>
          </>
        )}
      </Show>
      <dialog
        class={["ui-dialog", styles.end]}
        ref={dialog}
        aria-labelledby="end-title"
        onCancel={() => {
          exit = undefined;
        }}
      >
        <h2 id="end-title">End session?</h2>
        <p>
          Save your place to resume later. Ending permanently keeps your ratings and closes the
          session.
        </p>
        <button type="button" class="ui-button ui-button--primary" onClick={() => end("pause")}>
          Save &amp; Exit
        </button>
        <button type="button" class="ui-button ui-button--danger" onClick={() => end("end")}>
          End Session &amp; View Results
        </button>
        <button
          type="button"
          class="ui-button"
          onClick={() => {
            exit = undefined;
            dialog.close();
            surface.focus();
          }}
        >
          Continue Practice
        </button>
      </dialog>
    </div>
  );
}
