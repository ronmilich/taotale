import { Errored, For, Loading, Show, createMemo, isPending } from "solid-js";
import { apiGet } from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import controls from "../../components/Controls.module.css";
import styles from "./Settings.module.css";

export default function SystemStatus() {
  const status = createMemo(() => apiGet("/system/status", requestSignal(10_000)), {
    ssrSource: "client",
  });
  const reload = () => refreshRequest(status);
  const pending = () => isPending(status);
  const heading = (label: string, disabled?: () => boolean) => (
    <div class={styles.heading}>
      <h2 id="system-status-title">System status</h2>
      <button type="button" class={controls.secondary} disabled={disabled?.()} onClick={reload}>
        {label}
      </button>
    </div>
  );
  const checking = <p role="status">Checking system status…</p>;

  return (
    <Errored
      fallback={
        <>
          {heading("Retry status")}
          <p role="alert">Could not reach the local backend.</p>
        </>
      }
    >
      <Loading
        fallback={
          <>
            {heading("Refresh status", () => true)}
            {checking}
          </>
        }
      >
        {heading("Refresh status", pending)}
        <Show when={pending()}>{checking}</Show>
        <Show when={status()}>
          {(state) => (
            <>
              <dl class={styles.status}>
                <div>
                  <dt>PostgreSQL</dt>
                  <dd>{state().database === "ready" ? "Ready" : "Unavailable"}</dd>
                </div>
                <div>
                  <dt>Database schema</dt>
                  <dd>
                    {state().schema === "current" ? "Current" : "Unavailable"}
                    {state().expectedSchemaRevision
                      ? ` · Expected revision ${state().expectedSchemaRevision}`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt>Media storage</dt>
                  <dd>{state().media === "writable" ? "Writable" : "Unavailable"}</dd>
                </div>
                <div>
                  <dt>Azure Speech</dt>
                  <dd>
                    {state().speech.azureConfigured
                      ? "Credentials configured"
                      : "Credentials needed"}
                  </dd>
                </div>
                <div>
                  <dt>Audio generation</dt>
                  <dd>
                    {state().speech.provider === "mock"
                      ? state().speech.available
                        ? "Mock provider ready"
                        : "Mock provider unavailable"
                      : state().speech.available
                        ? "Azure runtime ready"
                        : "Azure runtime unavailable"}
                  </dd>
                </div>
                <div>
                  <dt>App version</dt>
                  <dd>{state().appVersion}</dd>
                </div>
                <For each={state().segmentation}>
                  {(entry) => (
                    <div>
                      <dt>{entry.languageCode === "zh-CN" ? "Mandarin" : "Korean"} segmentation</dt>
                      <dd>
                        {entry.strategyId} · {entry.version}
                      </dd>
                    </div>
                  )}
                </For>
              </dl>
              <p class={styles.hint}>
                Azure verifies credentials and connectivity when you generate audio.
              </p>
            </>
          )}
        </Show>
      </Loading>
    </Errored>
  );
}
