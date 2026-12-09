/**
 * Pet-side mode wiring — keeps the message window's existence in step with the
 * stored mode, the unified chat window, the dock request and her Step aside hide.
 */

import type {
  MessageWindowMode,
  MessageWindowSettingsStore,
} from "../../../settings/panels/message-window-settings";
import type { UnifiedShown } from "../../../settings/unified/unified-shown";
import type { RemoteSurfaces } from "../../bridge/message/message-remote";

interface MessageWindowModeDeps {
  store: Pick<MessageWindowSettingsStore, "setMode" | "subscribe">;
  remote: Pick<RemoteSurfaces, "onDock">;
  /** Show/hide handle for the message window. */
  window: { open(): void; hide(): void };
  /** Her Step aside state, when the runtime can report it. */
  listenStepAside?: (cb: (hidden: boolean) => void) => () => void;
  /** While the unified chat window shows, the message window hides; the stored mode is left as it is. */
  shown: Pick<UnifiedShown, "subscribe">;
  /** The effective mode — pinned to docked where there is no second window or while the unified window shows. */
  getMode(): MessageWindowMode;
}

export function wireMessageWindowMode({
  store,
  remote,
  window: messageWindow,
  listenStepAside,
  shown,
  getMode,
}: MessageWindowModeDeps): () => void {
  const apply = (mode: MessageWindowMode): void => {
    if (mode === "popped") messageWindow.open();
    else messageWindow.hide();
  };

  apply(getMode());
  const unsubscribe = store.subscribe(() => apply(getMode()));
  const unsubscribeShown = shown.subscribe(() => apply(getMode()));
  remote.onDock(() => store.setMode("docked"));
  // Her own hide takes the message window with it; showing brings back only what was popped.
  const unlistenAway = listenStepAside?.((hidden) => {
    if (hidden) messageWindow.hide();
    else apply(getMode());
  });

  return () => {
    unsubscribe();
    unsubscribeShown();
    unlistenAway?.();
  };
}
