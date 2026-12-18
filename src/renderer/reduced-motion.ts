/** Calls onChange with the current reduced-motion preference and each change; returns the stop. */
export function watchReducedMotion(onChange: (reduced: boolean) => void): () => void {
  let query: MediaQueryList | null;
  try {
    query =
      typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  } catch {
    query = null;
  }
  if (!query) {
    onChange(false);
    return () => {};
  }
  const media = query;
  const changed = (): void => onChange(media.matches);
  media.addEventListener("change", changed);
  onChange(media.matches);
  return () => media.removeEventListener("change", changed);
}
