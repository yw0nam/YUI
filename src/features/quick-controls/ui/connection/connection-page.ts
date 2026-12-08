/**
 * The Connection page: its view, and what the panel calls on it — the open, the entry, the
 * window's focus, a focus request and the close.
 */

import { createElement, createRef } from "react";
import { flushSync } from "react-dom";
import { createPageRevision, type PageView, pageStack } from "../page-view";
import { ConnectionPageView } from "./connection-page-view";
import type { DetailSettingsDeps, DetailSettingsHandle } from "./detail/detail-settings";
import { createHandEntry } from "./hand-entry";
import type { GuidedSetupHandle } from "./setup/guided-handle";
import type { GuidedSetupDeps } from "./setup/guided-setup";

export interface ConnectionPage extends PageView {
  /** Re-reads every source. */
  refresh(): void;
  /** Starts the model list read and the server line. */
  entered(): void;
  /** The window came back to the front: the free key's stored key is checked while the page shows. */
  windowFocused(): void;
  /** Focuses the chat key of the server in use, opening "Set it by hand" when it holds it. */
  focusKey(): void;
  /** Opens "Set it by hand" and focuses its chat type select without opening it. */
  focusChatType(): void;
  /** Lands the dirty keys, then the dirty endpoint fields, and drops the checks in flight. */
  close(): void;
}

export function createConnectionPage(deps: {
  guided: GuidedSetupDeps;
  detail: DetailSettingsDeps;
}): ConnectionPage {
  const { guided, detail } = deps;
  const stack = createRef<HTMLDivElement>();
  const hand = createRef<HTMLDetailsElement>();
  const guidedHandle = createRef<GuidedSetupHandle>();
  const detailHandle = createRef<DetailSettingsHandle>();
  const revision = createPageRevision();

  // The view's pre-paint check: the guided part is mounted by the time the page's layout effect runs.
  const opensHand = (): boolean => guidedHandle.current?.opensHand() ?? false;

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
            opensHand,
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
    close(): void {
      detailHandle.current?.commit();
      detailHandle.current?.close();
      guidedHandle.current?.closed();
    },
  };
}
