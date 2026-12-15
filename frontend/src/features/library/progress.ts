import type { SeriesSummary } from "../../api/client";

export function progressLabel(
  series: Pick<SeriesSummary, "completionPercentage" | "completedItemCount" | "publishedItemCount">,
) {
  if (series.completionPercentage == null) return "";
  const cap = series.completedItemCount < series.publishedItemCount ? 99 : 100;
  return `${series.completedItemCount} of ${series.publishedItemCount} completed · ${Math.min(cap, Math.round(series.completionPercentage))}%`;
}
