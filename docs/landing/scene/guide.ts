import { $, announce, moveTo, reduced, show } from "../shared/dom";
import { clamp } from "../shared/math";
import type { Hint } from "../story";
import { page } from "./page";
import { SEAT_MARK_HALF_PX, seatPoint, terminalRect, terminalTouched } from "./terminal";

/** Her wave after the landing lasts this long (entrance_pop.vrma, 1.3 s to 3.2 s); the hand comes after it. */
const WAVE_MS = 1900;
/** Between a label and the terminal's edge it stands at. */
const GAP = 18;
/** The corner's buttons end 58 px from the top; a label stands 8 px below them at the highest. */
const TOP = 66;
/** The arrow is 11 px long and stops 3 px before what it points at. */
const ARROW = 14;
const HINTS = {
  seat: {
    label: "Drag here",
    said: "She is here. Drag her onto the terminal, or press Drag here.",
  },
  move: {
    label: "Drag the window",
    said: "She is working. Drag the terminal, or press Drag the window. She stays seated.",
  },
};
const stage = $("stage"),
  coach = $("coach"),
  mark = $("seatMark"),
  arc = $("arc"),
  path = $<SVGPathElement>("arcPath"),
  head = $<SVGPathElement>("arcHead"),
  hand = $<SVGGElement>("arcHand");

type Point = { x: number; y: number };
export interface GuideDeps {
  /** Her waist on the page, where a drag starts; null while she is being dragged. */
  waist(): Point | null;
  /** Seats her on the terminal without a drag. */
  seat(): void;
  /** Moves the terminal without a drag. */
  slideTerminal(): void;
}

function putLabel(centre: number, y: number) {
  const p = page();
  moveTo(
    coach,
    clamp(centre - coach.offsetWidth / 2, 8, p.width - coach.offsetWidth - 8),
    clamp(y, TOP, p.height - coach.offsetHeight - 8),
  );
}

/** A dashed way from her to her seat, with a hand that goes along it. */
function drawWay(from: Point, labelTop: number, t: number) {
  const s = seatPoint(),
    term = terminalRect(),
    right = term.x + term.width,
    /** From below the terminal the way goes up its right side, clear of its text and her face. */
    below = from.y > s.y && from.x > term.x && from.x < right,
    to = { x: s.x, y: below ? s.y + ARROW : labelTop - ARROW },
    bend = below
      ? { x: right, y: (from.y + to.y) / 2 }
      : {
          x: (from.x + to.x) / 2,
          y: Math.max(20, Math.min(from.y, to.y) - Math.max(60, Math.abs(to.x - from.x) * 0.35)),
        };
  path.setAttribute("d", `M ${from.x} ${from.y} Q ${bend.x} ${bend.y} ${to.x} ${to.y}`);
  const turn = (Math.atan2(to.y - bend.y, to.x - bend.x) * 180) / Math.PI;
  head.setAttribute("transform", `translate(${to.x} ${to.y}) rotate(${turn})`);
  const k = reduced ? 0.5 : (t % 2200) / 1700,
    along = Math.min(1, k),
    p = path.getPointAtLength(path.getTotalLength() * along * along * (3 - 2 * along));
  hand.setAttribute("transform", `translate(${p.x} ${p.y})`);
  hand.style.opacity = String(k < 0.1 ? k * 10 : clamp((1.15 - k) * 7, 0, 1));
}

export function createGuide({ waist, seat, slideTerminal }: GuideDeps) {
  let hint: Hint = null,
    waited = 0,
    last = 0,
    frame = 0;
  coach.addEventListener("click", () => {
    // A second press while the label fades does nothing.
    if (!coach.classList.contains("on")) return;
    if (hint === "seat") seat();
    else slideTerminal();
  });
  function pointAtSeat() {
    const from = waist(),
      s = seatPoint(),
      top = s.y - GAP - coach.offsetHeight;
    if (!from) waited = 0;
    moveTo(mark, s.x - SEAT_MARK_HALF_PX, s.y - 2);
    putLabel(s.x, top);
    show(coach, from !== null);
    show(arc, waited > WAVE_MS);
    if (from && waited > WAVE_MS) drawWay(from, top, waited - WAVE_MS);
  }
  function pointAtTerminal() {
    const t = terminalRect();
    if (!terminalTouched()) putLabel(t.x + t.width / 2, t.y + t.height + GAP);
    show(coach, !terminalTouched());
  }
  function draw(now: number) {
    if (stage.dataset.paused === undefined) waited += now - last;
    last = now;
    if (hint === "seat") pointAtSeat();
    else pointAtTerminal();
    frame = requestAnimationFrame(draw);
  }
  return {
    show(next: Hint) {
      cancelAnimationFrame(frame);
      hint = next;
      waited = 0;
      last = performance.now();
      show(mark, hint === "seat");
      show(arc, false);
      show(coach, false);
      if (!hint) return;
      coach.textContent = HINTS[hint].label;
      announce(HINTS[hint].said);
      frame = requestAnimationFrame(draw);
    },
  };
}
