import { captureArtifact, expectDiagnostic, expectNoDiagnostics } from "@solidjs/diagnostics";
import { fireEvent, render, waitFor } from "@solidjs/testing-library";
import { Show, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { useFavorite } from "./useFavorite";

afterEach(() => vi.unstubAllGlobals());

it("shows a pending favorite immediately and restores the confirmed value on failure", async () => {
  const response = Promise.withResolvers<Response>();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => response.promise),
  );
  const item = { id: "article", isFavorite: false };

  function Favorite() {
    const { favorite, pending, failed, toggle } = useFavorite(() => item);
    return (
      <>
        <button
          type="button"
          aria-pressed={favorite() ? "true" : "false"}
          disabled={pending()}
          onClick={() => void toggle()}
        >
          Favorite
        </button>
        <Show when={failed()}>
          <p role="alert">Favorite failed</p>
        </Show>
      </>
    );
  }

  const { artifact } = await captureArtifact(
    async () => {
      const view = render(() => <Favorite />);
      const favorite = view.getByRole("button");

      fireEvent.click(favorite);
      flush();
      expect(favorite).toHaveAttribute("aria-pressed", "true");
      expect(favorite).toBeDisabled();

      response.resolve(new Response(null, { status: 503 }));
      await waitFor(() => expect(view.getByRole("alert")).toBeVisible());
      expect(favorite).toHaveAttribute("aria-pressed", "false");
      expect(favorite).toBeEnabled();
    },
    { scenario: "favorite rolls back after a failed write" },
  );

  expectDiagnostic(artifact, "OPTIMISTIC_REVERTED");
  expectNoDiagnostics(artifact, { allow: ["OPTIMISTIC_REVERTED"] });
});
