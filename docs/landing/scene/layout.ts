import { $, moveTo } from "../shared/dom";
import { clamp } from "../shared/math";
import { narrow, page } from "./page";
import { seatPoint, terminalRect } from "./terminal";

const EDGE = 16;

/** Puts the input, the last card and her bubble around the terminal she sits on. */
export function layout() {
  const p = page(),
    t = terminalRect(),
    seat = seatPoint(),
    ask = $("ask"),
    take = $("take"),
    pet = $("pet"),
    under = t.y + t.height + 14;
  const put = (el: HTMLElement, x: number, y: number, edge = EDGE) =>
    moveTo(
      el,
      clamp(x, edge, Math.max(edge, p.width - el.offsetWidth - edge)),
      clamp(y, edge, Math.max(edge, p.height - el.offsetHeight - edge)),
    );
  /** Room on her right, so what stands there leaves her face free. */
  const fits = (el: HTMLElement, gap: number) => seat.x + gap + el.offsetWidth + EDGE <= p.width;

  if (fits(ask, 180)) put(ask, seat.x + 180, t.y - 92);
  else put(ask, t.x, under);

  if (fits(pet, 60)) put(pet, seat.x + 60, t.y - pet.offsetHeight + 24, 0);
  else put(pet, seat.x - pet.offsetWidth / 2, t.y + 20, 0);

  const left = t.x,
    right = p.width - t.x - t.width;
  if (narrow()) put(take, EDGE, under);
  else if (left > right) put(take, Math.min(72, left - take.offsetWidth - 48), t.y + 36);
  else
    put(take, p.width - Math.min(72, right - take.offsetWidth - 48) - take.offsetWidth, t.y + 36);
}
