// The page moves the focus itself, so the browser cannot tell who needs to see the ring.
for (const [event, input] of [
  ["pointermove", "pointer"],
  ["pointerdown", "pointer"],
  ["keydown", "keys"],
] as const) {
  addEventListener(
    event,
    () => {
      document.documentElement.dataset.input = input;
    },
    { capture: true, passive: true },
  );
}

/** True when what the keyboard was on has gone, or it was on nothing yet. */
function adrift(): boolean {
  const at = document.activeElement;
  return (
    !at || at === document.body || at.checkVisibility?.({ visibilityProperty: true }) === false
  );
}

/** Hands the keyboard to the next choice when it is adrift, or stands on what only kept its place. */
export function handFocus(next: HTMLElement, keeper?: HTMLElement): void {
  if (adrift() || document.activeElement === keeper) next.focus({ preventScroll: true });
}
