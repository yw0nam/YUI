/** Focuses the row marked current, without scrolling. */
export function focusCurrentRow(container: Element | null): void {
  container?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true });
}
