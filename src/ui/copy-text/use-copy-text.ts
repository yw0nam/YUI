/** Copies text to the clipboard, keeping it to show when the clipboard refuses it. */

import { useState } from "react";
import { copyText } from "./copy-text";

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
