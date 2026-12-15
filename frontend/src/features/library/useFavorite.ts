import { action, createOptimistic, createSignal, type Accessor } from "solid-js";
import { setItemFavorite, type Item } from "../../api/client";

export function useFavorite(
  item: Accessor<Pick<Item, "id" | "isFavorite">>,
  reload?: () => Promise<unknown>,
  write: (id: string, value: boolean) => Promise<{ isFavorite: boolean }> = setItemFavorite,
) {
  const [confirmed, setConfirmed] = createSignal(() => item().isFavorite);
  const [favorite, setFavorite] = createOptimistic(confirmed);
  const [pending, setPending] = createOptimistic(false);
  const [failed, setFailed] = createSignal(false);

  const save = action(function* (id: string, next: boolean) {
    setPending(true);
    setFavorite(next);
    const result: Awaited<ReturnType<typeof write>> = yield write(id, next);
    setConfirmed(result.isFavorite);
    if (reload) yield reload();
  });

  async function toggle() {
    if (pending()) return;
    setFailed(false);
    try {
      await save(item().id, !favorite());
    } catch {
      setFailed(true);
    }
  }

  return { favorite, pending, failed, toggle };
}
