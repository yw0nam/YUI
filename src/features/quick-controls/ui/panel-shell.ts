/**
 * Panel shell — the open/close lifecycle of the panel that fills the settings window.
 * Each page's refresh is delegated to the onOpen callback;
 * each page's close (committing drafts, stopping the gain preview and the audition) to the onClose callback.
 */

import { isImeComposing } from "../../../ui/ime/is-ime-composing";

interface PanelShellDeps {
  /** Panel root node (el), already in the document. */
  root: HTMLElement;
  /** Injected by the host when Escape must close the OS window. Without it, Escape is a no-op. */
  closeWindow?: () => void;
  /** Refreshes every page on open. */
  onOpen: () => void;
  /** Closes every page before the window closes: drafts land, the gain preview and the audition stop. */
  onClose: () => void;
}

interface PanelShell {
  open(): void;
  dispose(): void;
}

export function createPanelShell(deps: PanelShellDeps): PanelShell {
  const { root, closeWindow, onOpen, onClose } = deps;

  let openState = false;

  // No ring on open — the first control, the character header's first button, stays unlit until
  // the user tabs.
  function focusFirst(): void {
    root
      .querySelector<HTMLElement>(`button:not([role="tab"]), input:not([role="tab"]), select`)
      ?.focus({ focusVisible: false });
  }

  function open(): void {
    if (openState) return;
    openState = true;
    onOpen();
    focusFirst();
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (!openState || e.key !== "Escape" || !closeWindow) return;
    // An open layer that took the Escape (a popover, a listbox) closes instead of the window.
    if (e.defaultPrevented) return;
    // An Escape that cancels an IME composition belongs to the IME (WKWebView reports keyCode 229).
    if (isImeComposing(e)) return;
    // A modal dialog over the panel owns its keys.
    if ((e.target as Element | null)?.closest?.("dialog[open]")) return;
    e.preventDefault();
    onClose(); // Each page's close (draft commit, audition stop) runs first.
    closeWindow();
  }

  // window, not document: a layer's document listener stops the Escape before it can bubble here.
  window.addEventListener("keydown", handleKeydown);

  function dispose(): void {
    window.removeEventListener("keydown", handleKeydown);
  }

  return { open, dispose };
}
