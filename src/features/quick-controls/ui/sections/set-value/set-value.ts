/** Writes a store value into a control unless the user is typing in it; true when it wrote or the value already matched. */

// concept-owner: input-sync
export function setValue(
  el: HTMLInputElement | HTMLTextAreaElement | null,
  value: string,
): boolean {
  if (!el) return false;
  if (el.ownerDocument.hasFocus() && el.ownerDocument.activeElement === el) return false;
  if (el.value !== value) el.value = value;
  return true;
}
