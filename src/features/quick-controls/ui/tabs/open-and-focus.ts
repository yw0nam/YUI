/** Opens the closed disclosures that hold a field, scrolls to it, and focuses it. */

/** Opens every closed `<details>` ancestor of `target`; `onOpen` sees each one opened. */
export function openClosedFolds(
  target: Element | null | undefined,
  onOpen?: (fold: HTMLDetailsElement) => void,
): void {
  for (
    let fold = target?.closest("details");
    fold;
    fold = fold.parentElement?.closest("details") ?? null
  ) {
    if (fold.open) continue;
    fold.open = true;
    onOpen?.(fold);
  }
}

export function openAndFocus(
  target: Element | null | undefined,
  opts: { focus?: boolean } = {},
): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  openClosedFolds(target);
  if (opts.focus === false) return target;
  target.scrollIntoView?.({ block: "center" });
  target.focus({ preventScroll: true });
  return target;
}
