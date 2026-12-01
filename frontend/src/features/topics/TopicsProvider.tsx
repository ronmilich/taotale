import { createContext, createSignal, useContext, type ParentProps } from "solid-js";
import { apiGet, type Topic } from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";

function createTopics() {
  const [catalog, setCatalog] = createSignal(
    () =>
      apiGet("/topics", requestSignal(15_000)).then(
        ({ items }) => items,
        () => null,
      ),
    { loadingValue: undefined, ssrSource: "client", lazy: true },
  );
  return {
    items: () => catalog() ?? undefined,
    failed: () => catalog() === null,
    reload: () => refreshRequest(catalog),
    save(topic: Topic) {
      setCatalog((current) =>
        [...(current ?? []).filter((entry) => entry.id !== topic.id), topic].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      );
    },
  };
}

const Topics = createContext<ReturnType<typeof createTopics>>();

export function TopicsProvider(props: ParentProps) {
  return <Topics value={createTopics()}>{props.children}</Topics>;
}

export function useTopics() {
  return useContext(Topics);
}
