import { FileJson, Upload } from "@lucide/solid";
import { For, createMemo, type ParentProps } from "solid-js";
import styles from "./Import.module.css";
import { maxBytes } from "./review";

export async function readJsonFile(file: File) {
  if (file.size > maxBytes) throw new Error("The file exceeds 1,000,000 UTF-8 bytes.");
  return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
}

export function ImportTools(
  props: ParentProps<{ load: (file: File) => void; disabled?: boolean }>,
) {
  let fileInput!: HTMLInputElement;
  return (
    <header class={styles.actions}>
      {props.children}
      <button
        type="button"
        class="ui-button"
        disabled={props.disabled}
        onClick={() => fileInput.click()}
      >
        <Upload size={17} aria-hidden="true" /> Upload file
      </button>
      <input
        ref={fileInput}
        hidden
        aria-label="Upload JSON file"
        type="file"
        accept=".json,application/json"
        disabled={props.disabled}
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          input.value = "";
          if (file) props.load(file);
        }}
      />
    </header>
  );
}

export function ImportFooter(props: ParentProps<{ bytes: number; vocabulary?: boolean }>) {
  return (
    <footer class={styles.actions}>
      <small class={styles.current} id="import-limits">
        {props.bytes.toLocaleString("en")} / 1,000,000 UTF-8 bytes
        {props.vocabulary && " · Up to 500 rows"}
      </small>
      {props.children}
    </footer>
  );
}

export default function JsonSource(props: {
  load: (file: File) => void;
  label: string;
  value: string;
  change: (text: string) => void;
  locked?: boolean;
  placeholder?: string;
}) {
  let highlight!: HTMLPreElement;
  const enabled = () => props.value.length <= 32_000;
  const tokens = createMemo(() => {
    if (!enabled()) return [];
    return props.value.split(
      /("(?:\\[\s\S]|[^"\\])*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g,
    );
  });
  return (
    <div class={styles.source} data-highlight={enabled() ? "true" : undefined}>
      <pre aria-hidden="true" ref={highlight}>
        <For each={tokens()} keyed={false}>
          {(token, index) => <span class={index % 2 ? styles.token : undefined}>{token()}</span>}
        </For>
        {"\n"}
      </pre>
      <textarea
        id="import-json"
        aria-label={props.label}
        onDragOver={(event) => {
          if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
        }}
        onDrop={(event) => {
          const file = event.dataTransfer?.files[0];
          if (!file) return;
          event.preventDefault();
          if (!props.locked) props.load(file);
        }}
        class="ui-input"
        value={props.value}
        rows={10}
        spellcheck="false"
        placeholder={props.placeholder ?? '[{"word":"…"}]'}
        readonly={props.locked}
        aria-describedby={props.locked ? undefined : "import-limits"}
        onInput={(event) => props.change(event.currentTarget.value)}
        onScroll={(event) => {
          highlight.scrollTop = event.currentTarget.scrollTop;
        }}
      />
      <div class={styles.hint} aria-hidden="true">
        <FileJson size={36} />
        <strong>Drop a JSON file here</strong>
        <span>or paste JSON directly</span>
      </div>
    </div>
  );
}
