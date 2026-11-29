/** The handle the page calls on the guided part, and which check entering the page runs. */

import { useLayoutEffect } from "react";
import type { SocketWait } from "../agent/socket/socket-wait";
import type { useTokenStatus } from "../connected/token-status";
import type { QuickStart } from "../quick-start/quick-start";
import { type ChatReading, entryCheck, holdsKey } from "./chat-reading";

/** What the page calls on the guided part; set while it is mounted. */
export interface GuidedSetupHandle {
  current: {
    /** The key field here is the server's in use: no server yet, or the free key's. */
    holdsKey(): boolean;
    /** A server is set that the guided part does not name, so "Set it by hand" opens on mount. */
    opensHand(): boolean;
    /** Reveals the free key's field and focuses it. */
    focusKey(): void;
    /** The page was entered: the done line and row 1 over a connection end and, unless "Set it by hand" checks, the connection is checked. */
    entered(handOpen: boolean): void;
    /** The window came back to the front: the free key's stored key is checked. */
    windowFocused(): void;
    /** The panel closed: the done line and row 1 over a connection end, and a check in flight is dropped. */
    closed(): void;
  } | null;
}

/** Sets `handle` over the guided part's current render. */
export function useGuidedHandle(
  handle: GuidedSetupHandle,
  o: {
    /** The stores as they are now. */
    readChat: () => ChatReading;
    quick: QuickStart;
    tokenStatus: ReturnType<typeof useTokenStatus>;
    wait: SocketWait | null;
    /** Picks No agent yet and opens the free key's rows. */
    revealFree: () => void;
    endDone: () => void;
    closeChoice: () => void;
  },
): void {
  useLayoutEffect(() => {
    const { quick, tokenStatus, wait } = o;
    handle.current = {
      holdsKey: () => holdsKey(o.readChat()),
      opensHand: () => o.readChat().server === "other",
      focusKey(): void {
        if (quick.on) {
          quick.focusKey();
          return;
        }
        o.revealFree();
        quick.paste.requestFocus();
      },
      entered(handOpen): void {
        o.endDone();
        o.closeChoice();
        if (handOpen) return;
        const chat = o.readChat();
        const check = entryCheck(chat);
        if (check === "free") quick.entered();
        else if (check === "token") tokenStatus.run(chat.url, chat.key);
        else if (check === "socket") wait?.watch();
      },
      windowFocused: () => quick.entered(),
      closed(): void {
        o.endDone();
        o.closeChoice();
        tokenStatus.abort();
      },
    };
    return () => {
      handle.current = null;
    };
  });
}
