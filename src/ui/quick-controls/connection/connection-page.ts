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
import type { QuickStartDeps, QuickStartHandle } from "./quick-start/quick-start";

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
  /** The window came back to the front: Quick start checks the stored key while the page shows. */
  windowFocused(): void;
  /** Focuses the chat key of the server in use, opening "Set it by hand" when it holds it. */
  focusKey(): void;
  /** Opens "Set it by hand" and focuses its chat type select without opening it. */
  focusChatType(): void;
  /** Lands the dirty keys, then the dirty endpoint fields. */
  commit(): void;
  /** The panel closed: drop the in-flight model list read. */
  close(): void;
}

export function createConnectionPage(deps: {
  quick: QuickStartDeps;
  detail: DetailSettingsDeps;
}): ConnectionPage {
  const { quick, detail } = deps;
  const stack: { current: HTMLDivElement | null } = { current: null };
  const hand: { current: HTMLDetailsElement | null } = { current: null };
  const quickHandle: QuickStartHandle = { current: null };
  const detailHandle: DetailSettingsHandle = { current: null };
  const revision = createPageRevision();

  const enterQuick = (): void => flushSync(() => quickHandle.current?.entered());
  const shown = (): boolean => !!stack.current && !stack.current.closest("[hidden]");
  // A toggle before the first entry is the mount's own: the entry reads then.
  let pageEntered = false;
  // The chat fields were entered since "Set it by hand" last opened.
  let handEntered = false;

  // The chat fields' entry runs only while "Set it by hand" is open.
  function enterHand(): void {
    if (!hand.current?.open) return;
    handEntered = true;
    detailHandle.current?.entered();
  }

  function handToggled(): void {
    if (!hand.current?.open) handEntered = false;
    else if (!handEntered && pageEntered && shown()) enterHand();
  }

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
            quick,
            detail,
            quickHandle,
            detailHandle,
            hand,
            onHandToggle: handToggled,
          }),
        { revision, ref: stack },
      ),
    refresh: revision.bump,
    entered(): void {
      pageEntered = true;
      enterHand();
      enterQuick();
    },
    windowFocused(): void {
      if (shown()) enterQuick();
    },
    focusKey(): void {
      if (quickHandle.current?.holdsKey()) {
        flushSync(() => quickHandle.current?.focusKey());
        return;
      }
      const input = openHand("#yui-chatkey-input");
      input?.scrollIntoView?.({ block: "center" });
      input?.focus({ preventScroll: true });
    },
    focusChatType: () => openHand(".yui-chat-type")?.focus(),
    commit: () => detailHandle.current?.commit(),
    close: () => detailHandle.current?.close(),
  };
}
