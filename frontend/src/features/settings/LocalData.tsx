import { Show, createSignal } from "solid-js";
import controls from "../../components/Controls.module.css";
import styles from "./Settings.module.css";

const backup = String.raw`$backup = powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\backup-data.ps1 -Backup
$backup`;

const restore = String.raw`$restore = powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\backup-data.ps1 -Restore -Path $backup
$restore`;

function Commands(props: { label: string; value: string }) {
  const [notice, setNotice] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(props.value);
      setFailed(false);
      setNotice("Commands copied.");
    } catch {
      setFailed(true);
      setNotice("Clipboard unavailable. Select and copy the commands below.");
    }
  }
  return (
    <>
      <button type="button" class={controls.secondary} onClick={() => void copy()}>
        Copy {props.label} commands
      </button>
      <Show when={notice()}>
        <p role={failed() ? "alert" : "status"}>{notice()}</p>
      </Show>
      <pre tabindex={0} class={styles.commands} aria-label={`${props.label} commands`}>
        <code>{props.value}</code>
      </pre>
    </>
  );
}

export default function LocalData() {
  return (
    <>
      <h2 id="local-data-title">Local data</h2>
      <dl class={styles.status}>
        <div>
          <dt>Articles and vocabulary</dt>
          <dd>PostgreSQL Docker volume</dd>
        </div>
        <div>
          <dt>Recordings and covers</dt>
          <dd>
            Media Docker volume at <code>/var/lib/taotale/media</code> inside the container
          </dd>
        </div>
        <div>
          <dt>Preferences</dt>
          <dd>This browser profile</dd>
        </div>
      </dl>
      <p>
        Keep the entire backup folder together. Save your browser profile and local setup
        credentials separately.
      </p>
      <details>
        <summary>Back up the local installation</summary>
        <p>
          Run these commands in PowerShell from the TaoTale repository root. The script pauses the
          API and saves the database, media, and checksum manifest in Documents.
        </p>
        <Commands label="backup" value={backup} />
      </details>
      <details>
        <summary>Restore a backup into a fresh installation</summary>
        <p>
          Set <code>$backup</code> to the backup folder and run these commands from the TaoTale
          repository root with port 18081 free. The script verifies the restored data before
          starting a separate Compose project.
        </p>
        <Commands label="restore" value={restore} />
        <p>
          Open the restored Library and check articles, vocabulary, covers, and playback at{" "}
          <a href="http://127.0.0.1:18081/library">127.0.0.1:18081</a>. Stop the restored stack with{" "}
          <code>docker compose --env-file infra/.env -f infra/compose.yaml -p $restore stop</code>.
        </p>
      </details>
    </>
  );
}
