/** IME composition, including the legacy key code when isComposing is unset. */

export function isImeComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}
