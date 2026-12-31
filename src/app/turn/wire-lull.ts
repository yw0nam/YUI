/** One OS idle subscription, Focus ended and dispose for the lull. */

import { createLull, type Lull } from "../../dispatcher/core/lull";
import { subscribeOsEvent } from "../../io/window/tauri-listen";
import { createLogger } from "../../logger";

export function wireLull(deps: {
  presentMaxIdleMs: () => number;
  subscribeFocusEnded?: (cb: () => void) => () => void;
}): Lull {
  const log = createLogger("wire-lull");
  const core = createLull({ presentMaxIdleMs: deps.presentMaxIdleMs });
  let disposed = false;
  let unlisten: (() => void) | undefined;
  void subscribeOsEvent({
    log,
    subscribeTag: "subscribe_lull_failed",
    onTick: (payload) => {
      if (payload.event_name !== "os_idle_tick") return;
      core.idleTick(payload.data.os_idle_ms ?? null);
    },
  }).then((stop) => {
    if (disposed) stop?.();
    else unlisten = stop;
  });
  const stopFocusEnded = deps.subscribeFocusEnded?.(() => core.focusEnded());
  return {
    subscribe: (cb) => core.subscribe(cb),
    idleTick: (idleMs) => core.idleTick(idleMs),
    focusEnded: () => core.focusEnded(),
    isInLull: () => core.isInLull(),
    dispose: () => {
      disposed = true;
      stopFocusEnded?.();
      unlisten?.();
      unlisten = undefined;
      core.dispose();
    },
  };
}
