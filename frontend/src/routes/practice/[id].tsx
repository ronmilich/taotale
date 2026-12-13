import { Title } from "@solidjs/meta";
import { useNavigate, type RouteProps } from "@solidjs/router";
import { Show, createMemo, createSignal } from "solid-js";
import { getPracticeSession, type PracticeSession } from "../../api/client";
import { requestSignal } from "../../api/reactive";
import { command, controllerFor } from "../../features/practice/controller";
import { directions, workflows } from "../../features/practice/setup";
import styles from "../../features/practice/Practice.module.css";
import { usePreferences } from "../../preferences/Preferences";

export default function Session(props: RouteProps<"/practice/:id">) {
  const preferences = usePreferences();
  const navigate = useNavigate();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const state = createMemo(
    () => getPracticeSession(props.params.id, requestSignal(15_000)).catch(() => null),
    { loadingValue: undefined, ssrSource: "client" },
  );
  async function pause(session: PracticeSession) {
    if (busy()) return;
    setBusy(true);
    try {
      await command(session, "pause");
      navigate("/practice");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div class={styles.page}>
      <Title>Practice session · TaoTale</Title>
      <Show when={state() === undefined}>
        <p role="status">Loading session…</p>
      </Show>
      <Show when={state() === null || failed()}>
        <p role="alert">Could not confirm the session. Return to Practice to check its status.</p>
      </Show>
      <Show when={state()}>
        {(session) => (
          <section class={styles.panel}>
            <header class={styles.row}>
              <div>
                <p class="ui-label--section">
                  {preferences.languages()?.find((item) => item.code === session().languageCode)
                    ?.displayName ?? session().languageCode}{" "}
                  · {workflows[session().workflow]}
                </p>
                <p>
                  {session().progress.ratedInitial} of {session().progress.initialSize} initial
                  cards rated · {session().progress.pendingRetries} pending retries
                </p>
              </div>
              <Show when={session().status === "ACTIVE" && controllerFor(session()) && !failed()}>
                <button
                  type="button"
                  class="ui-button"
                  disabled={busy()}
                  onClick={() => void pause(session())}
                >
                  Save &amp; Exit
                </button>
              </Show>
            </header>
            <Show
              when={session().status === "ACTIVE" && session().currentAttempt}
              fallback={<p>This session is no longer active.</p>}
            >
              {(attempt) => (
                <div class={styles.prompt}>
                  <p class="ui-label--section">
                    {directions.find((item) => item.value === attempt().direction)?.label}
                  </p>
                  <h1
                    lang={
                      attempt().direction === "RECOGNITION" ? session().languageCode : undefined
                    }
                  >
                    {attempt().prompt}
                  </h1>
                </div>
              )}
            </Show>
          </section>
        )}
      </Show>
      <a href="/practice">Back to Practice</a>
    </div>
  );
}
