/** The Character menu's Quit take state: slot, dimmed pills, Quit? target, flight and keys. */

import type { MenuHold, MenuHoldRect } from "../../../io/bridge/settings-bridge";
import { t } from "../../../ui/i18n";
import type { Fold } from "./layout";
import type { FlyingDraw, HeldTarget, MenuDrawStore } from "./menu-draw";
import { LIVE } from "./motion";

/** Minimum interactive size of the transparent Quit? target (36 px pill height, 44 px width). */
const HELD_MIN_WIDTH = 44;
const HELD_MIN_HEIGHT = 36;
/** Fallback pill height when the slot has not been laid out (jsdom). */
const SLOT_FALLBACK_HEIGHT = 36;
/** Flight step durations matching character-menu.css, plus a fallback margin. */
const FLIGHT_MOVE_MS = 180;
const FLIGHT_FADE_MS = 80;
const FLIGHT_MARGIN_MS = 50;

/** The column side Quit lives on: left when unfolded, else the folded side. */
export const takeSide = (fold: Fold): "left" | "right" => (fold === "none" ? "left" : fold);

/** Grows `rect` about its centre to at least 44 px wide and 36 px high. */
export function heldTargetBox(rect: MenuHoldRect): HeldTarget {
  const width = Math.max(HELD_MIN_WIDTH, rect.width);
  const height = Math.max(HELD_MIN_HEIGHT, rect.height);
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return { left: cx - width / 2, top: cy - height / 2, width, height };
}

function flightGeometry(slot: MenuHoldRect, target: MenuHoldRect) {
  const x = slot.x + slot.width / 2;
  const y = slot.y + slot.height / 2;
  const slotHeight = slot.height > 0 ? slot.height : SLOT_FALLBACK_HEIGHT;
  const dx = target.x + target.width / 2 - x;
  const dy = target.y + target.height / 2 - y;
  // Never scale to 0 even when a bridge rect has zero or negative height.
  const scale = target.height > 0 ? Math.max(0.1, target.height / slotHeight) : 1;
  return {
    x,
    y,
    atSlot: "translate(0px, 0px) translate(-50%, -50%) scale(1)",
    atRect: `translate(${dx}px, ${dy}px) translate(-50%, -50%) scale(${scale})`,
  };
}

export interface HoldSync {
  openConfirm: boolean;
  clearConfirm: boolean;
  /** True when carry/held needs Quit's list shown before rendering the taken state. */
  ensureQuitList: boolean;
  /** String to write to the polite status line, or null to leave it as is. */
  announcement: string | null;
  focusSlotIfMissing: boolean;
  focusQuit: boolean;
  flight: "carry" | "return" | null;
  dropFlight: boolean;
}

export function createMenuHold(deps: {
  mount: HTMLElement;
  store: MenuDrawStore;
  name(): string;
  actions: {
    take(side: "left" | "right"): void | Promise<void>;
    putBack(): void | Promise<void>;
    hover(over: "slot" | "held" | null): void | Promise<void>;
  };
}) {
  const { mount, store, actions } = deps;

  let asking = false;
  let puttingBack = false;
  let phase: MenuHold["phase"] | null = null;
  let rect: MenuHoldRect | null = null;
  let hovered: "slot" | "held" | null = null;
  let reportedHover: "slot" | "held" | null = null;
  let stopFlight: (() => void) | null = null;

  const isTaken = (): boolean => phase === "carry" || phase === "held";
  const isActive = (): boolean => phase === "reach" || phase === "carry" || phase === "held";
  const canHover = (): boolean => phase === "held" && !puttingBack;
  const canConfirm = (): boolean => phase === "held" && !puttingBack;

  function cancelFlight(): void {
    stopFlight?.();
    stopFlight = null;
    if (store.get().flying !== null) store.set({ flying: null });
  }

  function reset(): void {
    asking = false;
    puttingBack = false;
    phase = null;
    rect = null;
    hovered = null;
    reportedHover = null;
    stopFlight?.();
    stopFlight = null;
  }

  function measureSlot(): MenuHoldRect {
    const mountRect = mount.getBoundingClientRect();
    const slotEl = mount.querySelector<HTMLElement>(`${LIVE} [data-id="quit"]`);
    if (!slotEl) return { x: 0, y: 0, width: 0, height: SLOT_FALLBACK_HEIGHT };
    const r = slotEl.getBoundingClientRect();
    return {
      x: r.left - mountRect.left,
      y: r.top - mountRect.top,
      width: r.width,
      height: r.height,
    };
  }

  function waitTransition(prop: "transform" | "opacity", ms: number, done: () => void): () => void {
    const el = mount.querySelector(".yui-cmenu__flying");
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      done();
    };
    const onEnd = (e: Event): void => {
      if ((e as TransitionEvent).propertyName === prop) finish();
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      el?.removeEventListener("transitionend", onEnd);
    };
    el?.addEventListener("transitionend", onEnd);
    timer = setTimeout(finish, ms + FLIGHT_MARGIN_MS);
    return cleanup;
  }

  function setFlying(flying: FlyingDraw | null): void {
    store.set({ flying });
  }

  function startFlight(dir: "carry" | "return"): void {
    const target = rect;
    cancelFlight();
    if (!target) return;
    const geo = flightGeometry(measureSlot(), target);
    if (dir === "carry") {
      setFlying({ x: geo.x, y: geo.y, transform: geo.atSlot, opacity: 1 });
      void mount.offsetWidth;
      setFlying({ x: geo.x, y: geo.y, transform: geo.atRect, opacity: 1 });
      stopFlight = waitTransition("transform", FLIGHT_MOVE_MS, () => {
        setFlying({ x: geo.x, y: geo.y, transform: geo.atRect, opacity: 0 });
        stopFlight = waitTransition("opacity", FLIGHT_FADE_MS, () => {
          stopFlight = null;
          setFlying(null);
        });
      });
      return;
    }
    setFlying({ x: geo.x, y: geo.y, transform: geo.atRect, opacity: 0 });
    void mount.offsetWidth;
    setFlying({ x: geo.x, y: geo.y, transform: geo.atRect, opacity: 1 });
    stopFlight = waitTransition("opacity", FLIGHT_FADE_MS, () => {
      setFlying({ x: geo.x, y: geo.y, transform: geo.atSlot, opacity: 1 });
      stopFlight = waitTransition("transform", FLIGHT_MOVE_MS, () => {
        stopFlight = null;
        setFlying(null);
      });
    });
  }

  function requestPutBack(): boolean {
    if (!isActive() || puttingBack) return false;
    puttingBack = true;
    reportedHover = null;
    actions.putBack();
    return true;
  }

  function pickQuit(fold: Fold): "ignored" | "asked" | "put_back" {
    if (asking || phase === "reach") return "ignored";
    if (phase === "carry" || phase === "held") {
      return requestPutBack() ? "put_back" : "ignored";
    }
    asking = true;
    actions.take(takeSide(fold));
    return "asked";
  }

  function sync(next: MenuHold | undefined): HoldSync {
    const prev = phase;
    if (next?.phase === "in_place") {
      const openConfirm = asking;
      asking = false;
      puttingBack = false;
      reportedHover = null;
      phase = "in_place";
      rect = null;
      return {
        openConfirm,
        clearConfirm: false,
        ensureQuitList: false,
        announcement: null,
        focusSlotIfMissing: false,
        focusQuit: false,
        flight: null,
        dropFlight: false,
      };
    }
    if (next?.phase === "reach") {
      asking = false;
      reportedHover = null;
      phase = "reach";
      rect = null;
      return {
        openConfirm: false,
        clearConfirm: false,
        ensureQuitList: false,
        announcement: null,
        focusSlotIfMissing: false,
        focusQuit: false,
        flight: null,
        dropFlight: false,
      };
    }
    if (next?.phase === "carry") {
      const entered = prev !== "carry";
      asking = false;
      reportedHover = null;
      phase = "carry";
      rect = next.rect;
      return {
        openConfirm: false,
        clearConfirm: true,
        ensureQuitList: true,
        announcement: entered ? t("character_menu.hold_status", { name: deps.name() }) : null,
        focusSlotIfMissing: entered,
        focusQuit: false,
        flight: entered ? "carry" : null,
        dropFlight: false,
      };
    }
    if (next?.phase === "held") {
      const entered = prev !== "held";
      asking = false;
      const announce =
        prev !== "carry" && prev !== "held"
          ? t("character_menu.hold_status", { name: deps.name() })
          : null;
      phase = "held";
      rect = next.rect;
      if (entered && canHover() && hovered !== null && hovered !== reportedHover) {
        reportedHover = hovered;
        actions.hover(hovered);
      }
      return {
        openConfirm: false,
        clearConfirm: true,
        ensureQuitList: true,
        announcement: announce,
        focusSlotIfMissing: false,
        focusQuit: false,
        flight: null,
        dropFlight: false,
      };
    }
    if (next?.phase === "return") {
      const entered = prev !== "return";
      asking = false;
      puttingBack = false;
      reportedHover = null;
      phase = "return";
      rect = next.rect;
      return {
        openConfirm: false,
        clearConfirm: false,
        ensureQuitList: false,
        announcement: "",
        focusSlotIfMissing: false,
        focusQuit: entered,
        flight: entered ? "return" : null,
        dropFlight: false,
      };
    }
    // Absent hold: drop from carry/held restores at once; unrelated refreshes keep asking intact.
    if (prev === "carry" || prev === "held") {
      asking = false;
      puttingBack = false;
      reportedHover = null;
      phase = null;
      rect = null;
      return {
        openConfirm: false,
        clearConfirm: false,
        ensureQuitList: false,
        announcement: "",
        focusSlotIfMissing: false,
        focusQuit: true,
        flight: null,
        dropFlight: true,
      };
    }
    if (prev === "reach" || prev === "return") {
      puttingBack = false;
      reportedHover = null;
      phase = null;
      rect = null;
      return {
        openConfirm: false,
        clearConfirm: false,
        ensureQuitList: false,
        announcement: prev === "return" ? "" : null,
        focusSlotIfMissing: false,
        focusQuit: false,
        flight: null,
        dropFlight: false,
      };
    }
    phase = null;
    rect = null;
    return {
      openConfirm: false,
      clearConfirm: false,
      ensureQuitList: false,
      announcement: null,
      focusSlotIfMissing: false,
      focusQuit: false,
      flight: null,
      dropFlight: false,
    };
  }

  function handleKey(e: KeyboardEvent, onPutBack: () => void): boolean {
    if (!isActive() || !mount.querySelector(".yui-cmenu")) return false;
    if (e.key === "Enter" || e.key === " " || e.key === "Space") return true;
    e.preventDefault();
    if (e.key === "Escape") {
      onPutBack();
      return true;
    }
    if (
      e.key === "Tab" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown" ||
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight"
    ) {
      const slot = mount.querySelector<HTMLElement>(`${LIVE} [data-id="quit"]`);
      const heldEl = mount.querySelector<HTMLElement>(".yui-cmenu__held");
      const target = slot && heldEl ? (document.activeElement === slot ? heldEl : slot) : slot;
      target?.focus({ preventScroll: true });
    }
    return true;
  }

  function handleHover(e: PointerEvent, entering: boolean): void {
    if (e.pointerType !== "mouse" || !(e.target instanceof Element)) return;
    const isSlot = e.target.matches(`${LIVE} [data-id="quit"]`);
    const isHeld = e.target.matches(".yui-cmenu__held");
    if (!isSlot && !isHeld) return;
    const target: "slot" | "held" = isSlot ? "slot" : "held";
    if (entering) {
      hovered = target;
    } else if (hovered === target) {
      hovered = null;
    }
    if (canHover() && hovered !== reportedHover) {
      reportedHover = hovered;
      actions.hover(hovered);
    }
  }

  return {
    reset,
    cancelFlight,
    startFlight,
    pickQuit,
    requestPutBack,
    sync,
    handleKey,
    handleHover,
    isTaken,
    canConfirm,
    heldTarget: (): HeldTarget | null =>
      phase === "held" && !puttingBack && rect ? heldTargetBox(rect) : null,
  };
}
