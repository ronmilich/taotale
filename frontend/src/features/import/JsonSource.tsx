import { For, createMemo } from "solid-js";
import styles from "./Import.module.css";

export default function JsonSource(props: { value: string; change: (text: string) => void }) {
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
        placeholder='[{"word":"…"}]'
        aria-describedby="import-limits"
        onInput={(event) => props.change(event.currentTarget.value)}
        onScroll={(event) => {
          highlight.scrollTop = event.currentTarget.scrollTop;
        }}
      />
    </div>
  );
}
