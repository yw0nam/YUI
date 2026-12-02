/** Copies text to the clipboard, and keeps the text to show where the clipboard refuses it. */

import { useState } from "react";

/** Writes text to the clipboard; resolves false where the clipboard refuses it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A copy whose text `shown` holds, for the caller to draw as selectable text, after the clipboard refused it. */
export function useCopyText() {
  const [shown, setShown] = useState<string | null>(null);
  return {
    shown,
    async copy(text: string): Promise<boolean> {
      const ok = await copyText(text);
      setShown(ok ? null : text);
      return ok;
    },
  };
}
