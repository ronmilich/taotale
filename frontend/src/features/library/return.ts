import { useLocation } from "@solidjs/router";

// Keep the canonical route paths shareable. Only a Library URL from this
// history entry can override the default return destination.
export function useLibraryReturn() {
  const location = useLocation<{ library: string }>();
  return (fallback: string) => {
    const value = location.state?.library;
    return typeof value === "string" && value.startsWith("/library?") ? value : fallback;
  };
}
