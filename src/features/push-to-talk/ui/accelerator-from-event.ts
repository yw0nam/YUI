/** Reads a shortcut accelerator from a key event. */

import type { Os } from "../../../tauri-env";

export function acceleratorFromEvent(
  _event: Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">,
  _os: Os,
): unknown {
  return null;
}
