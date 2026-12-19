import { createProjection, type Accessor } from "solid-js";

// Keep the ordered selection for submission. Each row tracks only its own key.
export function createSelectionLookup(ids: Accessor<readonly (string | number)[]>) {
  return createProjection<Record<string, boolean>>(
    () => Object.fromEntries(ids().map((id) => [id, true])),
    {},
  );
}
