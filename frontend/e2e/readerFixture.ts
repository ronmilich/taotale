import { expect, type APIRequestContext } from "@playwright/test";
import type { Item } from "../src/api/client";

export async function publishedArticle(
  request: APIRequestContext,
  languageCode: Item["languageCode"],
  sourceText: string,
  chapter?: { title: string; seriesId: string },
) {
  const draft = await request.post("/api/v1/items", {
    data: { languageCode, title: "Reader fixture", sourceText, ...chapter },
  });
  expect(draft.status()).toBe(201);
  const { id, version } = (await draft.json()) as Item;
  const api = `/api/v1/items/${id}`;
  const job = await request.post(`${api}/audio/generate`, {
    headers: { "Idempotency-Key": crypto.randomUUID() },
    data: { expectedVersion: version },
  });
  expect(job.status()).toBe(202);
  const { generationId } = await job.json();
  await expect
    .poll(
      async () => {
        const response = await request.get(`${api}/audio/generations/${generationId}`);
        return (await response.json()).status;
      },
      { timeout: 15_000 },
    )
    .toBe("READY");
  const published = await request.post(`${api}/publish`, { data: { expectedVersion: version } });
  expect(published.status()).toBe(200);
  return api;
}
