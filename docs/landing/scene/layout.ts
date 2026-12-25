import { $, moveTo } from "../shared/dom";
import { clamp } from "../shared/math";
import { narrow, page } from "./page";
import { seatPoint, terminalRect } from "./terminal";

const EDGE = 16;

/** Puts the input, the last card and her bubble around the terminal she sits on. */
export function layout() {
  const p = page(),
    t = terminalRect(),
    seat = seatPoint();
  const put = (el: HTMLElement, x: number, y: number) =>
    moveTo(
      el,
      clamp(x, EDGE, Math.max(EDGE, p.width - el.offsetWidth - EDGE)),
      clamp(y, EDGE, Math.max(EDGE, p.height - el.offsetHeight - EDGE)),
    );
  const ask = $("ask"),
    take = $("take"),
    pet = $("pet"),
    under = t.y + t.height + 14;
  if (narrow()) {
    put(ask, EDGE, under);
    put(take, EDGE, under);
    put(pet, (p.width - pet.offsetWidth) / 2, t.y + 20);
  } else {
    put(ask, seat.x + 180, t.y - 92);
    put(take, Math.max(t.x + t.width + 48, p.width - take.offsetWidth - 72), t.y + 36);
    put(pet, seat.x + 60, t.y - pet.offsetHeight + 24);
  }
}
