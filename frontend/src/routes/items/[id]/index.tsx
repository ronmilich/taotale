import type { RouteProps } from "@solidjs/router";
import { Errored, Loading, Show, createMemo, isPending } from "solid-js";
import { ApiError, getItem } from "../../../api/client";
import { refreshRequest, requestSignal } from "../../../api/reactive";
import Page, { MissingPage } from "../../../components/Page";
import { samples } from "../../../features/library/samples";
import ReaderArticle from "../../../features/reader/ReaderArticle";

export default function Reader(props: RouteProps<"/items/:id">) {
  const article = createMemo(() =>
    Object.values(samples).find((entry) => entry.id === props.params.id),
  );
  const current = createMemo(
    () => {
      const id = props.params.id;
      if (article()) return;
      return getItem(id, requestSignal()).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return undefined;
        throw error;
      });
    },
    { ssrSource: "client" },
  );
  const retry = () => refreshRequest(current);

  return (
    <Show
      when={article()}
      fallback={
        <Errored
          fallback={
            <Page title="Article unavailable">
              <button type="button" class="ui-button" onClick={retry}>
                Retry
              </button>
            </Page>
          }
        >
          <Loading on={props.params.id} fallback={<p role="status">Loading article…</p>}>
            <Show when={current()} fallback={<MissingPage />} keyed>
              {(item) => (
                <Show
                  when={item.status === "published"}
                  fallback={
                    <Page
                      title={item.title?.trim() || "Untitled draft"}
                      description="This article is a draft."
                    >
                      <a href={`/create?draftId=${item.id}`}>Continue Editing</a>
                    </Page>
                  }
                >
                  <ReaderArticle
                    title={item.title?.trim() || "Untitled article"}
                    description={item.description}
                    language={item.languageCode}
                    source={item.sourceText}
                    item={item}
                    loading={isPending(current)}
                    retry={retry}
                  />
                </Show>
              )}
            </Show>
          </Loading>
        </Errored>
      }
    >
      {(sample) => (
        <ReaderArticle title={sample().title} language={sample().language} source={sample().text} />
      )}
    </Show>
  );
}
