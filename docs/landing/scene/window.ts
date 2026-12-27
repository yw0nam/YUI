import type { ScreenRect } from "../../../src/contract";
import { clamp } from "../shared/math";
import { browser } from "./browser";
import { placeBrowser } from "./layout";
import { page } from "./page";

export interface DragLimits {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const NUDGE_PX = 24;
const NAME = "The browser your agent works in.";
const el = browser.el;
const at = { x: 0, y: 0 };
let movable = false;
let limits: DragLimits | null = null;
let moved = () => {};
let dragging = (_on: boolean) => {};
let placed = false;
/** The visitor has moved the browser since it was placed. */
let touched = false;
let endDrag: () => void = () => {};

function write(): void {
  el.style.transform = `translate(${at.x}px, ${at.y}px)`;
}

function put(x: number, y: number): void {
  at.x = limits ? clamp(x, limits.minX, limits.maxX) : x;
  at.y = limits ? clamp(y, limits.minY, limits.maxY) : y;
  write();
  moved();
}

export function browserRect(): ScreenRect {
  return { ...at, width: el.offsetWidth, height: el.offsetHeight };
}

/** Puts the browser where the page opened it, before she sits on it. */
export function placeWindow(x: number, y: number): void {
  placed = true;
  touched = false;
  at.x = x;
  at.y = y;
  write();
}

/** Lets the visitor move the browser only while she sits on it, within the limits her seat allows. */
export function setDraggable(on: boolean, next: DragLimits | null = null): void {
  movable = on;
  limits = next;
  el.tabIndex = on ? 0 : -1;
  el.ariaLabel = on ? `${NAME} Drag it, or move it with the arrow keys.` : NAME;
  if (!on) endDrag();
}

/** On a page of a new size the browser is back where it opens; one the visitor moved stays, cut to the page. */
export function resized(): void {
  if (!placed) return;
  const home = placeBrowser();
  const p = page();
  if (!touched) placeWindow(home.x, home.y);
  else {
    at.x = clamp(at.x, p.x, Math.max(p.x, p.x + p.width - el.offsetWidth));
    at.y = clamp(at.y, p.y, Math.max(p.y, p.y + p.height - el.offsetHeight));
    write();
  }
}

export function onMoved(callback: () => void): void {
  moved = callback;
}

export function onDrag(callback: (dragging: boolean) => void): void {
  dragging = callback;
}

el.addEventListener("pointerdown", (e) => {
  if (!movable || e.button !== 0 || (e.target as Element).closest("a, button")) return;
  el.setPointerCapture(e.pointerId);
  const off = { x: at.x - e.clientX, y: at.y - e.clientY };
  let down = false;
  const drag = (ev: PointerEvent) => {
    if (!down) {
      down = true;
      dragging(true);
    }
    touched = true;
    put(ev.clientX + off.x, ev.clientY + off.y);
  };
  const end = () => {
    el.removeEventListener("pointermove", drag);
    endDrag = () => {};
    if (down) dragging(false);
  };
  endDrag = end;
  el.addEventListener("pointermove", drag);
  el.addEventListener("lostpointercapture", end, { once: true });
});

el.addEventListener("keydown", (e) => {
  if (!movable) return;
  const step = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }[e.key];
  if (!step || e.target !== el) return;
  e.preventDefault();
  touched = true;
  put(at.x + step[0] * NUDGE_PX, at.y + step[1] * NUDGE_PX);
});
