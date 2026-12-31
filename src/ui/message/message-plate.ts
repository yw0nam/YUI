/**
 * Name plate — the preset's face, its name, the state dot and label on the edge of the bubble's box.
 *
 * In the message window it is also the window's handle: the dock button, and the grab
 * target the OS window drag starts from.
 */

import "./message-plate.css";
import { createElement } from "react";
import type { PresetEntry } from "../../settings/preset/active-preset";
import { getLocale, subscribe as subscribeLocale } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type MessagePlateDraw, MessagePlateView } from "./message-plate-view";

export interface MessagePlate {
  readonly el: HTMLElement;
  /** Sets the name the plate shows. */
  setName(name: string): void;
  /** Shows the preset's face: its photo, else her portrait, else a dot in its hue. */
  setFace(entry: PresetEntry): void;
  /** Speech streams — "responding" while set, outranking waiting and busy. */
  setLive(live: boolean): void;
  /** An Ask or a Settings request card shows — "waiting" while set, above busy. */
  setWaiting(waiting: boolean): void;
  /** A turn runs — "thinking" while set, unless speech or a card outranks it. */
  setBusy(busy: boolean): void;
  /** Hides the plate, or shows it again; shown until told otherwise. */
  setShown(shown: boolean): void;
  dispose(): void;
}

interface MessagePlateOptions {
  mount: HTMLElement;
  /** Docks the surfaces back into the character window; without it the dock button is absent. */
  onDock?: () => void;
  /** Starts the OS window drag; without it the plate is not a grab target. */
  startDragging?: () => void;
}

export function createMessagePlate({
  mount,
  onDock,
  startDragging,
}: MessagePlateOptions): MessagePlate {
  const el = document.createElement("div");
  el.className = "yui-plate";

  let live = false;
  let waiting = false;
  let busy = false;

  const draw = createDrawStore<MessagePlateDraw>({
    name: "YUI",
    face: null,
    state: "idle",
    locale: getLocale(),
  });
  const view = mountReactRoot(el, createElement(MessagePlateView, { store: draw, onDock }), {
    name: "message-plate",
  });
  mount.prepend(el);

  const dockBtn = el.querySelector<HTMLButtonElement>(".yui-plate__dock");
  if (startDragging) el.dataset.draggable = "";

  function applyState(): void {
    const state = live ? "responding" : waiting ? "waiting" : busy ? "thinking" : "idle";
    el.dataset.state = state;
    draw.set({ state });
  }
  applyState();
  const unsubscribeLocale = subscribeLocale((locale) => draw.set({ locale }));

  function onMouseDown(e: MouseEvent): void {
    if (!startDragging) return;
    if (e.button !== 0) return;
    if (dockBtn?.contains(e.target as Node)) return;
    startDragging();
  }

  el.addEventListener("mousedown", onMouseDown);

  return {
    el,
    setName(value) {
      draw.set({ name: value });
    },
    setFace(entry) {
      draw.set({ face: entry });
    },
    setLive(value) {
      live = value;
      applyState();
    },
    setWaiting(value) {
      waiting = value;
      applyState();
    },
    setBusy(value) {
      busy = value;
      applyState();
    },
    setShown(shown) {
      el.hidden = !shown;
    },
    dispose() {
      unsubscribeLocale();
      el.removeEventListener("mousedown", onMouseDown);
      view.unmount();
      el.remove();
    },
  };
}
