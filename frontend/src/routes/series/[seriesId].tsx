import type { RouteProps } from "@solidjs/router";
import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { ApiError, getSeries } from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import Page from "../../components/Page";
import { progressLabel } from "../../features/library/progress";
import styles from "../../features/library/Library.module.css";
import { ReadingStatusLabel } from "../../features/library/ReadingStatusControl";
import { useLibraryReturn } from "../../features/library/return";

export default function Series(props: RouteProps<"/series/:seriesId">) {
  const back = useLibraryReturn();
  const detail = createMemo(
    () =>
      getSeries(props.params.seriesId, requestSignal(15_000)).catch((error) => {
        if (error instanceof ApiError && error.status === 404) return undefined;
        throw error;
      }),
    { ssrSource: "client" },
  );
  const library = () => back(`/library?languageCode=${detail()!.series.languageCode}`);
  return (
    <Errored
      fallback={
        <Page title="Series unavailable">
          <button type="button" class="ui-button" onClick={() => refreshRequest(detail)}>
            Retry
          </button>
          <a href={back("/library")}>Back to Library</a>
        </Page>
      }
    >
      <Loading on={props.params.seriesId} fallback={<p role="status">Loading Series…</p>}>
        <Show
          when={detail()}
          fallback={
            <Page title="Series not found">
              <a href={back("/library")}>Back to Library</a>
            </Page>
          }
        >
          {(data) => (
            <Page title={data().series.title} description={data().series.description ?? undefined}>
              <a href={library()}>Back to Library</a>
              <p class={styles.statistics}>
                {progressLabel(data().series) ||
                  (data().chapters.length
                    ? "Open a draft to prepare it for publication."
                    : "This Series has no chapters yet.")}
              </p>
              <ol class={styles.chapters}>
                <For each={data().chapters}>
                  {(chapter) => (
                    <li>
                      <a
                        state={JSON.stringify({ library: library() })}
                        href={
                          chapter.publicationStatus === "draft"
                            ? `/create?draftId=${chapter.itemId}`
                            : `/items/${chapter.itemId}`
                        }
                      >
                        {chapter.position}. {chapter.title?.trim() || "Untitled draft"}
                      </a>
                      <ReadingStatusLabel status={chapter.readingStatus} />
                    </li>
                  )}
                </For>
              </ol>
            </Page>
          )}
        </Show>
      </Loading>
    </Errored>
  );
}
