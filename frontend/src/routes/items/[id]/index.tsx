import type { RouteProps } from "@solidjs/router";
import { Errored, Show, createMemo } from "solid-js";
import { ApiError, getItem } from "../../../api/client";
import { refreshRequest, requestSignal } from "../../../api/reactive";
import Page from "../../../components/Page";
import { samples } from "../../../features/library/samples";
import { useLibraryReturn } from "../../../features/library/return";
import ReaderArticle from "../../../features/reader/ReaderArticle";

export default function Reader(props: RouteProps<"/items/:id">) {
  // Dispose the entire outgoing article, including its requests and playback,
  // as soon as the router accepts a new item after the Notes guard.
  return (
    <Show when={props.params.id} keyed>
      {(id) => <ReaderMount id={id} />}
    </Show>
  );
}

function ReaderMount(props: { id: string }) {
  const library = useLibraryReturn();
  const article = createMemo(() => Object.values(samples).find((entry) => entry.id === props.id));
  const current = createMemo(
    () => {
      const id = props.id;
      if (article()) return;
      return getItem(id, requestSignal(15_000)).then(
        (item) => {
          if (item.id !== id.toLowerCase()) throw new Error("Unexpected article");
          return item;
        },
        (error: unknown) => {
          if (error instanceof ApiError && error.status === 404) return null;
          throw error;
        },
      );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  const back = <a href={library("/library")}>Back to Library</a>;
  return (
    <Show
      when={article()}
      fallback={
        <Errored
          fallback={
            <Page title="Article unavailable">
              <button type="button" class="ui-button" onClick={() => refreshRequest(current)}>
                Retry
              </button>
              {back}
            </Page>
          }
        >
          <Show when={current() !== undefined} fallback={<p role="status">Loading article…</p>}>
            <Show
              when={current()}
              keyed
              fallback={
                <Page title="Page not found" description="This article is unavailable.">
                  {back}
                </Page>
              }
            >
              {(item) => (
                <Show
                  when={item.status === "published"}
                  fallback={
                    <Page
                      title={item.title?.trim() || "Untitled draft"}
                      description="This article is a draft."
                    >
                      <a
                        href={`/create?draftId=${item.id}`}
                        state={JSON.stringify({
                          library: library("/library?languageCode=" + item.languageCode),
                        })}
                      >
                        Continue Editing
                      </a>
                    </Page>
                  }
                >
                  <ReaderArticle
                    title={item.title?.trim() || "Untitled article"}
                    description={item.description}
                    language={item.languageCode}
                    source={item.sourceText}
                    item={item}
                  />
                </Show>
              )}
            </Show>
          </Show>
        </Errored>
      }
    >
      {(sample) => (
        <ReaderArticle title={sample().title} language={sample().language} source={sample().text} />
      )}
    </Show>
  );
}
