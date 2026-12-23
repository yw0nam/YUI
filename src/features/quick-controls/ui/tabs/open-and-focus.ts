/** Opens the closed disclosures that hold a field, scrolls to it, and focuses it. */

export function openAndFocus(
  target: Element | null | undefined,
  opts: { focus?: boolean } = {},
): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  for (
    let fold = target.closest("details");
    fold;
    fold = fold.parentElement?.closest("details") ?? null
  ) {
    if (!fold.open) fold.open = true;
  }
  if (opts.focus === false) return target;
  target.scrollIntoView?.({ block: "center" });
  target.focus({ preventScroll: true });
  return target;
}
