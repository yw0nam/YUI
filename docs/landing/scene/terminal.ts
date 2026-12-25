import { $, moveTo, reduced } from "../shared/dom";
import { clamp } from "../shared/math";
import { narrow, page } from "./page";

const NUDGE_PX = 24;
const SLIDE_PX = 160;
const SLIDE_MS = 400;
const SLIDE_MARGIN_PX = 16;
/** Half of the seat mark's 130 px width. */
export const SEAT_MARK_HALF_PX = 65;

const el = $("term");
const at = { x: 0, y: 0 };
let moved = () => {};
let touched = false;
let slide = 0;

export const terminalRect = () => ({ ...at, width: el.offsetWidth, height: el.offsetHeight });
/** Where she sits: on the visible top edge, right of the middle, clear of the page edge for the seat mark. */
export const seatPoint = () => {
  const p = page();
  const left = Math.max(at.x, p.x);
  const right = Math.min(at.x + el.offsetWidth, p.x + p.width);
  const min = Math.max(left, p.x + SEAT_MARK_HALF_PX);
  const max = Math.min(right, p.x + p.width - SEAT_MARK_HALF_PX);
  const preferred = at.x + el.offsetWidth * 0.68;
  return {
    x: min <= max ? clamp(preferred, min, max) : (left + right) / 2,
    y: at.y,
  };
};
export const terminalTouched = () => touched;
export const onTerminalMoved = (callback: () => void) => {
  moved = callback;
};

function put(x: number, y: number) {
  const p = page();
  at.x = clamp(x, 80 - el.offsetWidth, p.width - 80);
  at.y = clamp(y, 0, p.height - 40);
  moveTo(el, at.x, at.y);
  moved();
}

function stopSlide() {
  cancelAnimationFrame(slide);
}
export function placeTerminal() {
  const p = page();
  if (narrow()) put(16, Math.max(236, p.height * 0.3));
  else put(p.width * 0.05, Math.max(250, p.height * 0.34));
  fitTerminal();
}

/** Moves the terminal up when its bottom would leave the page. */
export function fitTerminal(): void {
  const lowest = page().height - el.offsetHeight - (narrow() ? 16 : 40);
  if (at.y > lowest) put(at.x, lowest);
}

/** Slides the terminal up to 160 px toward the most free room beside or below it, over 400 ms. */
export function slideTerminal(): void {
  const p = page();
  const fromX = at.x;
  const fromY = at.y;
  const ways = [
    { dx: 1, dy: 0, room: p.width - (fromX + el.offsetWidth) },
    { dx: -1, dy: 0, room: fromX },
    { dx: 0, dy: 1, room: p.height - (fromY + el.offsetHeight) },
  ];
  const way = ways.reduce((best, next) => (next.room > best.room ? next : best));
  const distance = Math.max(0, Math.min(SLIDE_PX, way.room - SLIDE_MARGIN_PX));
  const toX = fromX + way.dx * distance;
  const toY = fromY + way.dy * distance;
  touched = true;
  if (reduced) {
    put(toX, toY);
    return;
  }
  stopSlide();
  let started: number | null = null;
  const step = (now: number) => {
    started ??= now;
    const share = Math.min(1, (now - started) / SLIDE_MS);
    put(fromX + (toX - fromX) * share, fromY + (toY - fromY) * share);
    if (share < 1) slide = requestAnimationFrame(step);
  };
  slide = requestAnimationFrame(step);
}

el.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || (e.target as Element).closest("a, button")) return;
  stopSlide();
  el.setPointerCapture(e.pointerId);
  const off = { x: at.x - e.clientX, y: at.y - e.clientY };
  const drag = (ev: PointerEvent) => {
    touched = true;
    put(ev.clientX + off.x, ev.clientY + off.y);
  };
  el.addEventListener("pointermove", drag);
  el.addEventListener("lostpointercapture", () => el.removeEventListener("pointermove", drag), {
    once: true,
  });
});
el.addEventListener("keydown", (e) => {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
    e.key
  ];
  if (!step || e.target !== el) return;
  e.preventDefault();
  stopSlide();
  touched = true;
  put(at.x + step[0] * NUDGE_PX, at.y + step[1] * NUDGE_PX);
});
