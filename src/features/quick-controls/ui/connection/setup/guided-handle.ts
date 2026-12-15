/** The handle the page calls on the guided part, and which check entering the page runs. */

import { type Ref, useImperativeHandle } from "react";
import type { SocketWait } from "../agent/socket/socket-wait";
import { type ChatReading, entryCheck } from "./chat-reading";

/** What the page calls on the guided part; set while it is mounted. */
export interface GuidedSetupHandle {
  /** A server is set that the guided part does not name, so "Set it by hand" opens on mount. */
  opensHand(): boolean;
  /** The page was entered: the done line and row 1 over a connection end and, unless "Set it by hand" checks, the connection is checked. */
  entered(handOpen: boolean): void;
  /** The panel closed: the done line and row 1 over a connection end, and a check in flight is dropped. */
  closed(): void;
}

/** Exposes `handle` over the guided part's current render. */
export function useGuidedHandle(
  handle: Ref<GuidedSetupHandle>,
  o: {
    /** The stores as they are now. */
    readChat: () => ChatReading;
    wait: SocketWait | null;
    endDone: () => void;
    closeChoice: () => void;
  },
): void {
  useImperativeHandle(handle, () => {
    const { wait } = o;
    return {
      opensHand: () => o.readChat().server === "other",
      entered(handOpen): void {
        o.endDone();
        o.closeChoice();
        if (handOpen) return;
        const check = entryCheck(o.readChat());
        if (check === "socket") wait?.watch();
      },
      closed(): void {
        o.endDone();
        o.closeChoice();
      },
    };
  });
}
