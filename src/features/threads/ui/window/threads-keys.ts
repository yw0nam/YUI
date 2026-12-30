/** The Threads window's keys: the list shortcut toggles the list, Escape closes, ↑/↓ move through the list; a terminal keeps every key. */

import { isWindows } from "../../../../tauri-env";

/** The list shortcut as the toggle names it; Windows takes Win+Ctrl+S for speech recognition. */
export function listShortcut(): { label: string; aria: string } {
  return isWindows()
    ? { label: "Ctrl+B", aria: "Control+B" }
    : { label: "⌃⌘S", aria: "Control+Meta+S" };
}

function isListShortcut(e: KeyboardEvent): boolean {
  if (!e.ctrlKey || e.shiftKey || e.altKey) return false;
  return isWindows() ? !e.metaKey && e.code === "KeyB" : e.metaKey && e.code === "KeyS";
}

export function attachThreadsKeys(deps: {
  onToggleList(): void;
  onEscape(): void;
  onMove(delta: 1 | -1): void;
}): () => void {
  function onKeydown(e: KeyboardEvent): void {
    const target = e.target as Element | null;
    if (target?.closest?.(".xterm")) return;
    if (isListShortcut(e)) {
      e.preventDefault();
      deps.onToggleList();
      return;
    }
    if (e.key === "Escape") {
      deps.onEscape();
      return;
    }
    // A field, a select or a radio group keeps its arrows, and a shortcut is not a move.
    const own = "textarea, select, input, [role=combobox], [role=radiogroup]";
    if (target?.closest?.(own) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      deps.onMove(e.key === "ArrowDown" ? 1 : -1);
    }
  }
  document.addEventListener("keydown", onKeydown);
  return () => document.removeEventListener("keydown", onKeydown);
}
