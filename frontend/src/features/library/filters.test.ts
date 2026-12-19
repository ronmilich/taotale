import { expect, it } from "vitest";
import { readFilters } from "./filters";
import { progressLabel } from "./progress";

it("canonicalizes content, reading status and difficulty without counting defaults as filters", () => {
  const filters = (search: string) => readFilters(new URLSearchParams(search)).toString();
  expect(filters("type=all&readingStatus=all&status=all&sort=newest&favoritesOnly=false&q=+")).toBe(
    "",
  );
  expect(filters("type=other&readingStatus=new&readingStatus=completed")).toBe("");
  expect(filters("type=items&readingStatus=in_progress&difficulty=unspecified")).toBe(
    "type=items&readingStatus=in_progress&difficulty=unspecified",
  );
  expect(filters("type=series&readingStatus=completed&sort=oldest")).toBe(
    "type=series&readingStatus=completed&sort=oldest",
  );
});

it("shows the exact denominator and reserves 100% for completion", () => {
  const label = (completedItemCount: number, publishedItemCount: number) =>
    progressLabel({
      completedItemCount,
      publishedItemCount,
      completionPercentage: publishedItemCount
        ? (100 * completedItemCount) / publishedItemCount
        : null,
    });
  expect(label(0, 0)).toBe("");
  expect(label(2, 3)).toBe("2 of 3 completed · 67%");
  expect(label(999, 1000)).toBe("999 of 1000 completed · 99%");
  expect(label(1000, 1000)).toBe("1000 of 1000 completed · 100%");
});
