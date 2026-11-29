/**
 * The Connection page: its view, and what the panel calls on it — the open, the entry, the
 * window's focus, a focus request and the close.
 */

import { createElement } from "react";
import { flushSync } from "react-dom";
import type { PushSocketState } from "../../../io/chat/push/push-socket";
import { createPageRevision, type PageView, pageStack } from "../page-view";
import { ConnectionPageView } from "./connection-page-view";
import type { DetailSettingsDeps, DetailSettingsHandle } from "./detail/detail-settings";
import { createHandEntry } from "./hand-entry";
import type { GuidedSetupDeps, GuidedSetupHandle } from "./setup/guided-setup";

/** The push transport as the settings panel uses it: a state to show and a conversation to reset. */
export interface PushSocketPanelPort {
  getState(): PushSocketState;
  onState(cb: (state: PushSocketState) => void): () => void;
  sendReset(): boolean;
  /** Drop the backoff wait and open now — what the status line's button asks for. */
  reconnectNow(): void;
}

export interface ConnectionPage extends PageView {
  /** Re-reads every source: the open hook. */
  refresh(): void;
  /** The page was entered (the panel opened on it, or its rail item was selected). */
  entered(): void;
  /** The window came back to the front: the free key's stored key is checked while the page shows. */
  windowFocused(): void;
  /** Focuses the chat key of the server in use, opening "Set it by hand" when it holds it. */
  focusKey(): void;
  /** Opens "Set it by hand" and focuses its chat type select without opening it. */
  focusChatType(): void;
  /** Lands the dirty keys, then the dirty endpoint fields. */
  commit(): void;
  /** The panel closed: drop the checks in flight. */
  close(): void;
}

export function createConnectionPage(deps: {
  guided: GuidedSetupDeps;
  detail: DetailSettingsDeps;
}): ConnectionPage {
  const { guided, detail } = deps;
  const stack: { current: HTMLDivElement | null } = { current: null };
  const hand: { current: HTMLDetailsElement | null } = { current: null };
  const guidedHandle: GuidedSetupHandle = { current: null };
  const detailHandle: DetailSettingsHandle = { current: null };
  const revision = createPageRevision();

  const shown = (): boolean => !!stack.current && !stack.current.closest("[hidden]");
  const handEntry = createHandEntry({
    isOpen: () => !!hand.current?.open,
    isShown: shown,
    enterChat: () => detailHandle.current?.entered(),
  });

  // Opens the disclosure and returns the field it holds.
  function openHand(selector: string): HTMLElement | null | undefined {
    if (hand.current) hand.current.open = true;
    return stack.current?.querySelector<HTMLElement>(selector);
  }

  return {
    view: () =>
      pageStack(
        () =>
          createElement(ConnectionPageView, {
            guided,
            detail,
            guidedHandle,
            detailHandle,
            hand,
            openHand: () => void openHand(".yui-chat-type"),
            onHandToggle: handEntry.toggled,
          }),
        { revision, ref: stack },
      ),
    refresh: revision.bump,
    entered(): void {
      handEntry.entered();
      flushSync(() => guidedHandle.current?.entered(!!hand.current?.open));
    },
    windowFocused(): void {
      if (shown()) flushSync(() => guidedHandle.current?.windowFocused());
    },
    focusKey(): void {
      if (guidedHandle.current?.holdsKey()) {
        flushSync(() => guidedHandle.current?.focusKey());
        return;
      }
      const input = openHand("#yui-chatkey-input");
      input?.scrollIntoView?.({ block: "center" });
      input?.focus({ preventScroll: true });
    },
    focusChatType: () => openHand(".yui-chat-type")?.focus(),
    commit: () => detailHandle.current?.commit(),
    close(): void {
      detailHandle.current?.close();
      guidedHandle.current?.closed();
    },
  };
}
