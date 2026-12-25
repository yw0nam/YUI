import { $, moveTo, reduced } from "../shared/dom";
import { clamp } from "../shared/math";
import { narrow, page } from "./page";

const NUDGE_PX = 24;
const SLIDE_PX = 160;
const SLIDE_MS = 400;

const el = $("term");
const at = { x: 0, y: 0 };
let moved = () => {};
let touched = false;
let slide = 0;

export const terminalRect = () => ({ ...at, width: el.offsetWidth, height: el.offsetHeight });
/** Where she sits: on the top edge, right of the middle. */
export const seatPoint = () => ({ x: at.x + el.offsetWidth * 0.68, y: at.y });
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
export function placeTerminal() {
  const p = page();
  if (narrow()) put(16, Math.max(236, p.height * 0.3));
  else put(p.width * 0.05, clamp(p.height * 0.34, 250, p.height - el.offsetHeight - 40));
}

/** Moves the terminal 160 px toward the side with more room, over 400 ms, or at once under reduced motion. */
export function slideTerminal(): void {
  const p = page();
  const from = at.x;
  const y = at.y;
  const roomRight = p.width - (from + el.offsetWidth);
  const to = from + (from > roomRight ? -SLIDE_PX : SLIDE_PX);
  touched = true;
  if (reduced) {
    put(to, y);
    return;
  }
  cancelAnimationFrame(slide);
  let started: number | null = null;
  const step = (now: number) => {
    started ??= now;
    const share = Math.min(1, (now - started) / SLIDE_MS);
    put(from + (to - from) * share, y);
    if (share < 1) slide = requestAnimationFrame(step);
  };
  slide = requestAnimationFrame(step);
}

el.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || (e.target as Element).closest("a, button")) return;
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
  touched = true;
  put(at.x + step[0] * NUDGE_PX, at.y + step[1] * NUDGE_PX);
});
