/** Shows a pet window's boot-failure notice with native cursor capture, then runs dismiss cleanup and enables click-through on dismiss. */

import { setWindowIgnoreCursorEvents } from "../../io/window/pet/hit-test";
import { type BootErrorCause, showBootError } from "../../ui/notices/boot-error";

export function showPetBootError(opts: {
  root: HTMLElement;
  err: unknown;
  register: (dispose: () => void) => void;
  cause?: BootErrorCause;
  onDismiss?: () => void;
}): void {
  showBootError(opts.root, opts.err, opts.register, {
    cause: opts.cause,
    onDismiss: () => {
      opts.onDismiss?.();
      setWindowIgnoreCursorEvents(true);
    },
  });
  // The OS flag outlives a reload or crash, and no hit test runs on this path.
  setWindowIgnoreCursorEvents(false);
}
