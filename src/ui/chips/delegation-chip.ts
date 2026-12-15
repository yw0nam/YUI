/**
 * Delegation chip — the WebSocket transport's one status surface beside the avatar.
 *
 * Pure renderer — firing ≠ judgment: this only *draws* the delegations list the WebSocket client
 * feeds and the state that socket reports. While the socket is ready it carries the running
 * count and its tap toggles the list popover; while it is connecting, reconnecting or failed
 * it names that state in the name plate's words, and its tap opens the settings panel's
 * Connection tab, which holds the reconnect action; while it is disconnected — no transport in
 * use — it draws nothing.
 * A held press folds the chip to its dot, and the fold is a per-device choice.
 */

import "./delegation-chip.css";
import { createElement } from "react";
import type { WebSocketClientState } from "../../io/chat/websocket/websocket-client";
import type { DelegationItem } from "../../io/chat/websocket/websocket-frames";
import type { DelegationChipSettingsStore } from "../../settings/panels/delegation-chip-settings";
import { afterFadeOut } from "../fade-out/fade-out";
import { getLocale, subscribe as subscribeLocale, t } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type DelegationChipDraw, DelegationChipView } from "./delegation-chip-view";
import { DELEGATION_REFRESH_MS } from "./delegation-rows";
import { holdToFold } from "./hold-to-fold";

/** Where the WebSocket client stands, as the chip reads it — the real socket or a window's mirror. */
export interface WebSocketStatePort {
  getState(): WebSocketClientState;
  onState(cb: (state: WebSocketClientState) => void): () => void;
}

/** The delegations list as the chip reads it — the pet window's store or a window's mirror. */
export interface DelegationsPort {
  get(): DelegationItem[];
  runningCount(): number;
  subscribe(cb: (items: DelegationItem[]) => void): () => void;
}

interface DelegationChipOptions {
  mount: HTMLElement;
  store: DelegationsPort;
  /** Per-device fold choice. */
  collapsed: DelegationChipSettingsStore;
  /**
   * The transport the chip reports on: disconnected draws nothing; connecting, reconnecting and
   * failed read as a lost connection.
   */
  webSocketState: WebSocketStatePort;
  /** Opens the settings panel's Connection tab — what a tap does while the connection is lost. */
  onOpenSettings: () => void;
  /** Starts hidden, for a window that has nothing to report yet. */
  suppressed?: boolean;
  now?: () => number;
}

export interface DelegationChip {
  el: HTMLElement;
  /** Hides the chip entirely — the popped-out surfaces carry it instead. */
  setSuppressed(suppressed: boolean): void;
  dispose(): void;
}

export function createDelegationChip({
  mount,
  store,
  collapsed,
  webSocketState,
  onOpenSettings,
  suppressed: initialSuppressed = false,
  now = Date.now,
}: DelegationChipOptions): DelegationChip {
  const el = document.createElement("div");
  el.className = "yui-deleg";
  el.hidden = true;
  const draw = createDrawStore<DelegationChipDraw>({
    label: "",
    count: "",
    expanded: false,
    locale: getLocale(),
    items: [],
    now: now(),
    open: false,
    hidden: true,
  });
  const view = mountReactRoot(el, createElement(DelegationChipView, { store: draw }), {
    name: "delegation-chip",
  });
  mount.appendChild(el);
  const chipBtn = el.querySelector<HTMLButtonElement>(".yui-deleg__chip")!;
  const listEl = el.querySelector<HTMLElement>(".yui-deleg__list")!;

  let visible = false;
  let listOpen = false;
  let suppressed = initialSuppressed;
  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  let cancelListFade: (() => void) | null = null;
  let cancelHideFade: (() => void) | null = null;
  let listFrame: number | null = null;
  let showFrame: number | null = null;

  function clearRefreshTimer(): void {
    if (refreshTimer !== null) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  function onListKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") closeList();
  }

  function openList(): void {
    if (listOpen) return;
    listOpen = true;
    // A close's fade was still running; its settle must not hide the list that is opening again.
    cancelListFade?.();
    cancelListFade = null;
    draw.set({ expanded: true, items: store.get(), now: now(), hidden: false });
    listFrame = requestAnimationFrame(() => {
      listFrame = null;
      draw.set({ open: true });
    });
    document.addEventListener("keydown", onListKeydown);
  }

  function closeList(): void {
    if (!listOpen) return;
    listOpen = false;
    if (listFrame !== null) {
      cancelAnimationFrame(listFrame);
      listFrame = null;
    }
    draw.set({ expanded: false, open: false });
    document.removeEventListener("keydown", onListKeydown);
    cancelListFade?.();
    cancelListFade = afterFadeOut(listEl, () => {
      cancelListFade = null;
      if (!listOpen) draw.set({ hidden: true });
    });
  }

  function hide(): void {
    if (!visible) return;
    visible = false;
    clearRefreshTimer();
    closeList();
    if (showFrame !== null) {
      cancelAnimationFrame(showFrame);
      showFrame = null;
    }
    el.classList.remove("is-visible");
    cancelHideFade?.();
    cancelHideFade = afterFadeOut(el, () => {
      cancelHideFade = null;
      if (!visible) el.hidden = true;
    });
  }

  function show(): void {
    if (visible) return;
    visible = true;
    el.hidden = false;
    showFrame = requestAnimationFrame(() => {
      showFrame = null;
      el.classList.add("is-visible");
    });
  }

  /** The name plate's short wording for a live loss, so the chip, the plate and the Connection tab name one cause. */
  function lostLabel(state: WebSocketClientState): string {
    switch (state.kind) {
      case "reconnecting":
        return t("plate.reconnecting");
      case "failed":
        return t("plate.key_rejected");
      default:
        return t("svc.chat_status_connecting");
    }
  }

  function refresh(): void {
    const state = webSocketState.getState();
    const kind = state.kind;
    // disconnected means no transport is in use — nothing was asked to be up, so nothing is lost.
    if (kind === "disconnected") {
      el.classList.remove("is-lost");
      hide();
      return;
    }
    // Every live loss shows the red dot; the label names which loss.
    const lost = kind !== "ready";
    el.classList.toggle("is-lost", lost);
    if (suppressed) {
      hide();
      return;
    }
    if (lost) {
      clearRefreshTimer();
      closeList();
      draw.set({ expanded: undefined, label: lostLabel(state), count: "" });
      el.dataset.chipCount = "1";
      show();
      return;
    }
    if (draw.get().expanded === undefined) draw.set({ expanded: listOpen });
    const items = store.get();
    const running = store.runningCount();
    if (running === 0) {
      hide();
      return;
    }
    const label =
      running === 1 ? t("deleg.chip_running_one") : t("deleg.chip_running", { n: running });
    draw.set({ label, count: String(running) });
    el.dataset.chipCount = String(running);
    if (listOpen) draw.set({ items, now: now() });
    show();
    // A chip already visible from the lost state still needs the timer the lost branch cleared.
    if (refreshTimer === null) refreshTimer = setInterval(refresh, DELEGATION_REFRESH_MS);
  }

  function applyCollapsed(isFolded: boolean): void {
    el.classList.toggle("is-mini", isFolded);
    if (isFolded) closeList();
  }

  const fold = holdToFold(chipBtn, collapsed);

  function onClick(): void {
    if (fold.swallowClick()) return;
    if (collapsed.get().collapsed) {
      collapsed.setCollapsed(false);
      return;
    }
    if (webSocketState.getState().kind !== "ready") {
      onOpenSettings();
      return;
    }
    if (listOpen) closeList();
    else openList();
  }

  chipBtn.addEventListener("click", onClick);

  // Created outside main.ts's locale remount set, so the labels re-apply here.
  const unsubscribeLocale = subscribeLocale((locale) => {
    draw.set({ locale });
    refresh();
  });

  const unsubscribeStore = store.subscribe(() => refresh());
  const unsubscribeWebSocketState = webSocketState.onState(() => refresh());
  const unsubscribeCollapsed = collapsed.subscribe((s) => applyCollapsed(s.collapsed));
  applyCollapsed(collapsed.get().collapsed);
  refresh();

  function dispose(): void {
    clearRefreshTimer();
    if (listFrame !== null) {
      cancelAnimationFrame(listFrame);
      listFrame = null;
    }
    if (showFrame !== null) {
      cancelAnimationFrame(showFrame);
      showFrame = null;
    }
    document.removeEventListener("keydown", onListKeydown);
    cancelListFade?.();
    cancelHideFade?.();
    unsubscribeStore();
    unsubscribeWebSocketState();
    unsubscribeCollapsed();
    unsubscribeLocale();
    fold.dispose();
    chipBtn.removeEventListener("click", onClick);
    view.unmount();
    el.remove();
  }

  return {
    el,
    setSuppressed(next): void {
      if (suppressed === next) return;
      suppressed = next;
      refresh();
    },
    dispose,
  };
}
