/** When the chat fields under "Set it by hand" are entered: on page entry while open, and when it opens on the shown page. */

export function createHandEntry(deps: {
  /** Whether "Set it by hand" is open. */
  isOpen: () => boolean;
  /** Whether the page shows. */
  isShown: () => boolean;
  /** Enters the chat fields: their model list read. */
  enterChat: () => void;
}): { entered(): void; toggled(): void } {
  // A toggle before the first entry is the mount's own: the entry reads then.
  let pageEntered = false;
  // The chat fields were entered since "Set it by hand" last opened.
  let chatEntered = false;

  function enter(): void {
    if (!deps.isOpen()) return;
    chatEntered = true;
    deps.enterChat();
  }

  return {
    /** The page was entered. */
    entered(): void {
      pageEntered = true;
      enter();
    },
    /** "Set it by hand" opened or closed. */
    toggled(): void {
      if (!deps.isOpen()) chatEntered = false;
      else if (!chatEntered && pageEntered && deps.isShown()) enter();
    },
  };
}
