/** The Character menu's Quit take state: slot, dimmed pills, Quit? target, flight and keys. */

import type { MenuHold, MenuHoldRect } from "../../../io/bridge/settings-bridge";
import { t } from "../../../ui/i18n";
import type { MenuActions } from "./character-menu";
import { createExit } from "./exit";
import { isActivateKey } from "./keys";
import type { Fold } from "./layout";
import type { FlyingDraw, HeldTarget, MenuDrawStore } from "./menu-draw";
import { LIVE } from "./motion";

/** Minimum interactive size of the transparent Quit? target (36 px pill height, 44 px width). */
const HELD_MIN_WIDTH = 44;
const HELD_MIN_HEIGHT = 36;
/** Fallback pill height when the slot has no layout. */
const SLOT_FALLBACK_HEIGHT = 36;

/** The column side Quit lives on: left when unfolded, else the folded side. */
const takeSide = (fold: Fold): "left" | "right" => (fold === "none" ? "left" : fold);

/** Grows `rect` about its centre to at least 44 px wide and 36 px high. */
function heldTargetBox(rect: MenuHoldRect): HeldTarget {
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

export function createMenuHold(deps: {
  mount: HTMLElement;
  store: MenuDrawStore;
  name(): string;
  actions: Pick<MenuActions, "take" | "putBack" | "hover">;
  focusRow(row: Element | null | undefined): void;
  render(): void;
  setConfirm(id: string | null): void;
  setAnnouncement(text: string): void;
  showQuitList(): void;
}) {
  const { mount, store, actions, focusRow, render, setConfirm, setAnnouncement, showQuitList } =
    deps;

  let asking = false;
  let puttingBack = false;
  let phase: MenuHold["phase"] | null = null;
  let rect: MenuHoldRect | null = null;
  let hovered: "slot" | "held" | null = null;
  let reportedHover: "slot" | "held" | null = null;
  const flight = createExit();

  const isTaken = (): boolean => phase === "carry" || phase === "held";
  const isActive = (): boolean => phase === "reach" || phase === "carry" || phase === "held";
  const canHover = (): boolean => phase === "held" && !puttingBack;
  const canConfirm = (): boolean => phase === "held" && !puttingBack;
  const quitRow = (): Element | null => mount.querySelector(`${LIVE} [data-id="quit"]`);
  const heldEl = (): Element | null => mount.querySelector(".yui-cmenu__held");

  function cancelFlight(): void {
    flight.cancel();
    if (store.get().flying !== null) store.set({ flying: null });
  }

  function reset(): void {
    asking = false;
    puttingBack = false;
    phase = null;
    rect = null;
    hovered = null;
    reportedHover = null;
    flight.cancel();
    setAnnouncement("");
    const cur = store.get();
    if (cur.held !== null || cur.flying !== null || cur.statusAnnouncement !== "") {
      store.set({ held: null, flying: null, statusAnnouncement: "" });
    }
  }

  function measureSlot(): MenuHoldRect {
    const mountRect = mount.getBoundingClientRect();
    const slotEl = quitRow();
    if (!slotEl) return { x: 0, y: 0, width: 0, height: SLOT_FALLBACK_HEIGHT };
    const r = slotEl.getBoundingClientRect();
    return {
      x: r.left - mountRect.left,
      y: r.top - mountRect.top,
      width: r.width,
      height: r.height,
    };
  }

  function setFlying(flying: FlyingDraw | null): void {
    store.set({ flying });
  }

  function runStep(property: "transform" | "opacity", done: () => void): void {
    const el = mount.querySelector(".yui-cmenu__flying");
    flight.run(el ? [el] : [], done, property);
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
      runStep("transform", () => {
        setFlying({ x: geo.x, y: geo.y, transform: geo.atRect, opacity: 0 });
        runStep("opacity", () => setFlying(null));
      });
      return;
    }
    setFlying({ x: geo.x, y: geo.y, transform: geo.atRect, opacity: 0 });
    void mount.offsetWidth;
    setFlying({ x: geo.x, y: geo.y, transform: geo.atRect, opacity: 1 });
    runStep("opacity", () => {
      setFlying({ x: geo.x, y: geo.y, transform: geo.atSlot, opacity: 1 });
      runStep("transform", () => setFlying(null));
    });
  }

  function requestPutBack(): void {
    if (!isActive() || puttingBack) return;
    const wasOnHeld = document.activeElement?.closest(".yui-cmenu__held") !== null;
    puttingBack = true;
    reportedHover = null;
    actions.putBack();
    render();
    if (wasOnHeld) focusRow(quitRow());
  }

  function pickQuit(fold: Fold): void {
    if (asking || phase === "reach") return;
    if (phase === "carry" || phase === "held") {
      requestPutBack();
      return;
    }
    asking = true;
    actions.take(takeSide(fold));
  }

  /** Syncs the menu to `next`, owning render, flight, announcement and focus when the hold acts. */
  function sync(next: MenuHold | undefined, focused: string | undefined): boolean {
    const prev = phase;
    const wasOnHeld = document.activeElement?.closest(".yui-cmenu__held") !== null;
    if (next?.phase === "in_place") {
      const openConfirm = asking;
      asking = false;
      puttingBack = false;
      reportedHover = null;
      phase = "in_place";
      rect = null;
      if (!openConfirm) return false;
      setConfirm("quit");
      render();
      focusRow(quitRow());
      return true;
    }
    if (next?.phase === "reach") {
      asking = false;
      reportedHover = null;
      phase = "reach";
      rect = null;
      return false;
    }
    if (next?.phase === "carry") {
      const entered = prev !== "carry";
      asking = false;
      reportedHover = null;
      phase = "carry";
      rect = next.rect;
      if (!quitRow()) showQuitList();
      setConfirm(null);
      if (entered) setAnnouncement(t("character_menu.hold_status", { name: deps.name() }));
      render();
      if (entered) {
        startFlight("carry");
        const slot = quitRow();
        if (slot && document.activeElement !== slot) focusRow(slot);
      }
      return true;
    }
    if (next?.phase === "held") {
      const entered = prev !== "held";
      asking = false;
      const announce = prev !== "carry" && prev !== "held";
      phase = "held";
      rect = next.rect;
      if (!quitRow()) showQuitList();
      setConfirm(null);
      if (announce) setAnnouncement(t("character_menu.hold_status", { name: deps.name() }));
      render();
      if (entered && canHover() && hovered !== null && hovered !== reportedHover) {
        reportedHover = hovered;
        actions.hover(hovered);
      }
      return true;
    }
    if (next?.phase === "return") {
      const entered = prev !== "return";
      asking = false;
      puttingBack = false;
      reportedHover = null;
      phase = "return";
      rect = next.rect;
      setAnnouncement("");
      render();
      if (entered) {
        startFlight("return");
        if (focused === "quit" || wasOnHeld) focusRow(quitRow());
      }
      return true;
    }
    // Absent hold: drop from carry/held restores at once; unrelated refreshes keep asking intact.
    if (prev === "carry" || prev === "held") {
      asking = false;
      puttingBack = false;
      reportedHover = null;
      phase = null;
      rect = null;
      cancelFlight();
      setAnnouncement("");
      render();
      if (focused === "quit" || wasOnHeld) focusRow(quitRow());
      return true;
    }
    if (prev === "reach" || prev === "return") {
      puttingBack = false;
      reportedHover = null;
      phase = null;
      rect = null;
      if (prev === "return") setAnnouncement("");
      return false;
    }
    phase = null;
    rect = null;
    return false;
  }

  function handleKey(e: KeyboardEvent): boolean {
    if (!isActive() || !mount.querySelector(".yui-cmenu")) return false;
    if (isActivateKey(e.key)) return true;
    e.preventDefault();
    if (e.key === "Escape") {
      requestPutBack();
      return true;
    }
    if (
      e.key === "Tab" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown" ||
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight"
    ) {
      const slot = quitRow();
      const held = heldEl();
      focusRow(slot && held ? (document.activeElement === slot ? held : slot) : slot);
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
    pickQuit,
    sync,
    handleKey,
    handleHover,
    isTaken,
    canConfirm,
    heldTarget: (): HeldTarget | null =>
      phase === "held" && !puttingBack && rect ? heldTargetBox(rect) : null,
  };
}
