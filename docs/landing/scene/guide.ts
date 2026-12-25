import { $, announce, moveTo, reduced, show } from "../shared/dom";
import { clamp } from "../shared/math";
import type { Hint } from "../story";
import { page } from "./page";
import { seatPoint, terminalRect, terminalTouched } from "./terminal";

const IDLE_MS = 3000;
const coach = $("coach"),
  mark = $("seatMark"),
  arc = $("arc"),
  path = $<SVGPathElement>("arcPath"),
  head = $<SVGPathElement>("arcHead"),
  hand = $<SVGGElement>("arcHand");

type Point = { x: number; y: number };
export interface GuideSubject {
  /** Her waist on the page, where a drag starts; null while she is being dragged. */
  waist(): Point | null;
}

function label(text: string, x: number, y: number) {
  coach.textContent = text;
  show(coach, true);
  const p = page();
  moveTo(
    coach,
    clamp(x, 8, p.width - coach.offsetWidth - 8),
    clamp(y, 8, p.height - coach.offsetHeight - 8),
  );
}

/** A dashed way from her to her seat, with a hand that goes along it. */
function drawWay(from: Point, to: Point, t: number) {
  const x = (from.x + to.x) / 2,
    y = Math.max(20, Math.min(from.y, to.y) - Math.max(60, Math.abs(to.x - from.x) * 0.35));
  path.setAttribute("d", `M ${from.x} ${from.y} Q ${x} ${y} ${to.x} ${to.y}`);
  const length = path.getTotalLength(),
    end = path.getPointAtLength(length),
    near = path.getPointAtLength(length - 4),
    turn = (Math.atan2(end.y - near.y, end.x - near.x) * 180) / Math.PI;
  head.setAttribute("transform", `translate(${end.x} ${end.y}) rotate(${turn})`);
  if (reduced) return;
  const k = (t % 2200) / 1700,
    p = path.getPointAtLength(length * (0.15 + 0.7 * Math.min(1, k)));
  hand.setAttribute("transform", `translate(${p.x} ${p.y})`);
  hand.style.opacity = String(k < 0.1 ? k * 10 : clamp((1.15 - k) * 7, 0, 1));
}

export function createGuide(her: GuideSubject) {
  let hint: Hint = null,
    since = 0,
    frame = 0;
  function draw(now: number) {
    const from = her.waist();
    if (hint === "seat") {
      const s = seatPoint(),
        idle = from !== null && now - since > IDLE_MS;
      moveTo(mark, s.x - 65, s.y - 2);
      if (from) label("Drag here", s.x - coach.offsetWidth / 2, s.y - 58);
      else {
        show(coach, false);
        since = now;
      }
      show(arc, idle);
      if (idle) drawWay(from, { x: s.x, y: s.y - 64 }, now - since - IDLE_MS);
    } else if (hint === "move") {
      const t = terminalRect();
      if (terminalTouched()) show(coach, false);
      else label("Drag the window", t.x + 24, t.y + t.height - coach.offsetHeight - 18);
    }
    frame = requestAnimationFrame(draw);
  }
  return {
    show(next: Hint) {
      cancelAnimationFrame(frame);
      hint = next;
      since = performance.now();
      show(mark, hint === "seat");
      show(arc, false);
      show(coach, false);
      if (hint === "seat")
        announce("She is here. Drag her onto the terminal, or focus her and press Enter.");
      if (hint) frame = requestAnimationFrame(draw);
    },
  };
}
