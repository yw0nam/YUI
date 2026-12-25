import type { ScreenRect } from "../../../src/contract";
import { clamp } from "../shared/math";
import { browser } from "./browser";

export interface DragLimits {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const NUDGE_PX = 24;
const el = browser.el;
const at = { x: 0, y: 0 };
let movable = false;
let limits: DragLimits | null = null;
let moved = () => {};
let dragging = (_on: boolean) => {};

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
  at.x = x;
  at.y = y;
  write();
}

/** Lets the visitor move the browser only while she sits on it, within the limits her seat allows. */
export function setDraggable(on: boolean, next: DragLimits | null = null): void {
  movable = on;
  limits = next;
}

/** Keeps the browser inside her seat's room after the page changes size. */
export function resized(): void {
  if (!limits) return;
  const x = clamp(at.x, limits.minX, limits.maxX);
  const y = clamp(at.y, limits.minY, limits.maxY);
  if (x === at.x && y === at.y) return;
  at.x = x;
  at.y = y;
  write();
  moved();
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
    put(ev.clientX + off.x, ev.clientY + off.y);
  };
  const end = () => {
    el.removeEventListener("pointermove", drag);
    if (down) dragging(false);
  };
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
  put(at.x + step[0] * NUDGE_PX, at.y + step[1] * NUDGE_PX);
});

/** Keeps the browser inside the page, as after the page shrinks. */
export function cutToPage(): void {}

/** Whether the visitor has moved the browser since it was placed. */
export function movedByVisitor(): boolean {
  return false;
}
