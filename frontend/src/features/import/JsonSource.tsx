import { For, createMemo } from "solid-js";
import styles from "./Import.module.css";
import { maxBytes } from "./review";

export async function readJsonFile(file: File) {
  if (file.size > maxBytes) throw new Error("The file exceeds 1,000,000 UTF-8 bytes.");
  return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
}

export function FileInput(props: { load: (file: File) => void; disabled?: boolean }) {
  return (
    <label class="ui-field">
      <span class="ui-label">Upload JSON file</span>
      <input
        class="ui-input"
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
    </label>
  );
}

export default function JsonSource(props: {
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
    <div class={styles.source} data-highlight={enabled()}>
      <pre aria-hidden="true" ref={highlight}>
        <For each={tokens()} keyed={false}>
          {(token, index) => <span class={index % 2 ? styles.token : undefined}>{token()}</span>}
        </For>
        {"\n"}
      </pre>
      <textarea
        id="import-json"
        class="ui-input"
        value={props.value}
        rows={12}
        spellcheck="false"
        placeholder={props.placeholder ?? '[{"word":"…"}]'}
        readonly={props.locked}
        aria-describedby="import-limits"
        onInput={(event) => props.change(event.currentTarget.value)}
        onScroll={(event) => {
          highlight.scrollTop = event.currentTarget.scrollTop;
        }}
      />
    </div>
  );
}
