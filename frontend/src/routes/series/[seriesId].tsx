import type { RouteProps } from "@solidjs/router";
import { Show } from "solid-js";
import SeriesDetailsPage from "../../features/series/SeriesDetailsPage";

export default function Series(props: RouteProps<"/series/:seriesId">) {
  return (
    <Show when={props.params.seriesId} keyed>
      {(id) => <SeriesDetailsPage id={id} />}
    </Show>
  );
}
