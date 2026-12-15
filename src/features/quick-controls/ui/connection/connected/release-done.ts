/** The Connection page's release done line: set once a ready names the app's release after one on the same address named another. */

import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";
import { isPushApi } from "../../../../../contract";
import type { PushSocketState } from "../../../../../io/chat/push/push-socket";
import { releaseGap } from "../../../../../io/chat/push/release-gap";
import type { ChatReading } from "../setup/chat-reading";

export function useReleaseDone(
  chat: ChatReading,
  pushState: PushSocketState | undefined,
  setDone: Dispatch<SetStateAction<string | null>>,
): void {
  // The last ready seen for an address and whether it named another release; entering the page leaves it be.
  const last = useRef<{ url: string; gap: boolean } | null>(null);
  useEffect(() => {
    if (!isPushApi(chat.api) || pushState?.kind !== "ready" || pushState.base_url !== chat.url)
      return;
    const named = pushState.backend_version;
    const gap = named !== undefined && releaseGap(__APP_VERSION__, named) !== null;
    if (last.current?.url === chat.url && last.current.gap && named === __APP_VERSION__) {
      setDone((shown) => shown ?? "release.done");
    }
    last.current = { url: chat.url, gap };
  }, [pushState, chat.api, chat.url, setDone]);
}
