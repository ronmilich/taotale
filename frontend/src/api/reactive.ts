import { affects, onCleanup, refresh, type SourceAccessor } from "solid-js";

export function requestSignal(timeout?: number) {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  return timeout === undefined
    ? controller.signal
    : AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
}

export function refreshRequest(source: SourceAccessor<unknown>) {
  affects(source);
  // The source delivers errors to its reactive consumers.
  void refresh(source).catch(() => {});
}
