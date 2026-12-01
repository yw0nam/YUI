/** The heart-count attitude icon: five slots whose fill and idle motion read a character's Attitude. */

import { prefersReducedMotion } from "../../ambient/liveliness/tier1";
import type { Attitude } from "../../contract/types";
import "./hearts.css";

type Kind = "empty" | "crack" | "ice" | "rose" | "half" | "glow";

const HEART =
  "M12 21.2C6.2 16.6 2.5 13.2 2.5 8.9 2.5 5.9 4.8 3.6 7.7 3.6c1.8 0 3.4.9 4.3 2.3.9-1.4 2.5-2.3 4.3-2.3 2.9 0 5.2 2.3 5.2 5.3 0 4.3-3.7 7.7-9.5 12.3z";
const CRACK_LEFT = "M-3-3H12V5.9L10.3 9.4 13.4 12.1 10.7 15.3 12 21.2V27H-3Z";
const CRACK_RIGHT = "M27-3H12V5.9L10.3 9.4 13.4 12.1 10.7 15.3 12 21.2V27H27Z";
const GLOSS = "M5.4 8.6c.4-1.7 1.8-2.7 3.3-2.5";

const KINDS: Record<Attitude, readonly Kind[]> = {
  hostile: ["crack", "empty", "empty", "empty", "empty"],
  cold: ["ice", "empty", "empty", "empty", "empty"],
  neutral: ["rose", "rose", "empty", "empty", "empty"],
  warm: ["rose", "rose", "rose", "half", "empty"],
  close: ["glow", "glow", "glow", "glow", "glow"],
};
const EMPTY: readonly Kind[] = ["empty", "empty", "empty", "empty", "empty"];

/** Higher is closer; `none` sits below hostile so a change to or from it reads as a rise or a fall. */
const RANK: Record<Attitude | "none", number> = {
  none: -1,
  hostile: 0,
  cold: 1,
  neutral: 2,
  warm: 3,
  close: 4,
};

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const RISE = [
  { transform: "scale(.2)", opacity: 0 },
  { transform: "scale(1.3)", opacity: 1, offset: 0.55 },
  { transform: "none", opacity: 1 },
];
const FALL = [
  { transform: "none", opacity: 1 },
  { transform: "scale(.4)", opacity: 0 },
];

const kindsOf = (attitude: Attitude | "none"): readonly Kind[] =>
  attitude === "none" ? EMPTY : KINDS[attitude];

/** A colour swap between the two pink fills a morph leaves in place. */
const sameFill = (a: Kind, b: Kind): boolean =>
  a === b || (a === "glow" && b === "rose") || (a === "rose" && b === "glow");

const SVG_NS = "http://www.w3.org/2000/svg";
let seq = 0;
interface Motion {
  anims: Animation[];
  swaps: [Element, Element][];
  removes: Element[];
}
const inFlight = new WeakMap<HTMLElement, Motion>();

function slotMarkup(uid: string, kind: Kind, faintState: boolean): string {
  let drawing: string;
  if (kind === "crack") {
    drawing =
      `<defs><clipPath id="${uid}-cl"><path d="${CRACK_LEFT}"/></clipPath>` +
      `<clipPath id="${uid}-cr"><path d="${CRACK_RIGHT}"/></clipPath></defs>` +
      `<g class="yui-hearts__lean" transform="translate(-.9 .3) rotate(-7 12 21)">` +
      `<path class="yui-hearts__crack" d="${HEART}" clip-path="url(#${uid}-cl)"/></g>` +
      `<g class="yui-hearts__lean" transform="translate(.9 .3) rotate(7 12 21)">` +
      `<path class="yui-hearts__crack" d="${HEART}" clip-path="url(#${uid}-cr)"/></g>`;
  } else if (kind === "ice") {
    drawing = `<path class="yui-hearts__ice" d="${HEART}"/>`;
  } else if (kind === "rose") {
    drawing = `<path class="yui-hearts__rose" d="${HEART}"/>`;
  } else if (kind === "half") {
    drawing =
      `<defs><clipPath id="${uid}-half"><rect x="-3" y="-3" width="15" height="30"/></clipPath></defs>` +
      `<g clip-path="url(#${uid}-half)"><path class="yui-hearts__half" d="${HEART}"/></g>` +
      `<path class="yui-hearts__half-outline" d="${HEART}"/>`;
  } else if (kind === "glow") {
    drawing =
      `<defs><linearGradient id="${uid}-rose" gradientUnits="userSpaceOnUse" x1="0" y1="3" x2="0" y2="21.5">` +
      `<stop offset="0" class="yui-hearts__stop-top"/>` +
      `<stop offset=".45" class="yui-hearts__stop-mid"/>` +
      `<stop offset="1" class="yui-hearts__stop-deep"/></linearGradient></defs>` +
      `<path class="yui-hearts__glow" d="${HEART}" fill="url(#${uid}-rose)"/>` +
      `<path class="yui-hearts__gloss" d="${GLOSS}"/>`;
  } else {
    drawing = `<path class="yui-hearts__outline" d="${HEART}"/>`;
  }
  const faint = faintState ? " is-faint" : "";
  return `<g class="yui-hearts__draw${faint}"><g class="yui-hearts__ink">${drawing}</g></g>`;
}

function slotEl(kind: Kind, faintState: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("yui-hearts__slot");
  svg.dataset.kind = kind;
  svg.innerHTML = slotMarkup(`yui-hearts-${++seq}`, kind, faintState);
  return svg;
}

/** Five slots for `attitude`; `none` draws the faint outlines of a target not rated yet. */
export function heartsEl(attitude: Attitude | "none"): HTMLElement {
  const el = document.createElement("span");
  el.className = "yui-hearts";
  el.dataset.attitude = attitude;
  el.setAttribute("aria-hidden", "true");
  for (const kind of kindsOf(attitude)) el.append(slotEl(kind, attitude === "none"));
  return el;
}

/** Applies any morph still running, so the next change starts from the attitude the icon shows. */
function settle(el: HTMLElement): void {
  const motion = inFlight.get(el);
  if (!motion) return;
  inFlight.delete(el);
  for (const anim of motion.anims) anim.cancel();
  for (const [old, next] of motion.swaps) if (old.parentNode === el) el.replaceChild(next, old);
  for (const node of motion.removes) node.remove();
}

/** Moves the icon to `to`, lighting hearts left to right on a rise and shrinking them right to left on a fall. */
export function setHearts(
  el: HTMLElement,
  to: Attitude | "none",
  { animate }: { animate: boolean },
): void {
  const from = (el.dataset.attitude ?? "none") as Attitude | "none";
  if (from === to) {
    if (!animate) settle(el);
    return;
  }
  settle(el);
  el.dataset.attitude = to;
  const before = kindsOf(from);
  const after = kindsOf(to);
  const rise = RANK[to] > RANK[from];
  const reduced = animate && prefersReducedMotion();
  const faint = to === "none";
  const dimChanged = (from === "none") !== faint;
  const slots = [...el.children];
  const motion: Motion = { anims: [], swaps: [], removes: [] };
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    const changed = before[i] !== after[i];
    if (!changed && !dimChanged) continue;
    if ((!changed || sameFill(before[i]!, after[i]!)) && !reduced) {
      el.replaceChild(slotEl(after[i]!, faint), slot);
      continue;
    }
    const next = slotEl(after[i]!, faint);
    if (!animate) {
      el.replaceChild(next, slot);
    } else if (reduced) {
      const outgoing = document.createElementNS(SVG_NS, "g");
      outgoing.setAttribute("class", "yui-hearts__outgoing");
      while (slot.firstChild) outgoing.append(slot.firstChild);
      next.append(outgoing);
      el.replaceChild(next, slot);
      const ink = next.querySelector(".yui-hearts__ink");
      const out = outgoing.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 200,
        easing: EASE,
        fill: "forwards",
      });
      const into = ink?.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 200,
        easing: EASE,
        fill: "forwards",
      });
      motion.anims.push(out, ...(into ? [into] : []));
      motion.removes.push(outgoing);
      out.finished.then(
        () => outgoing.remove(),
        () => {},
      );
    } else if (rise) {
      el.replaceChild(next, slot);
      motion.anims.push(
        next.animate(RISE, { duration: 380, delay: i * 70, easing: EASE, fill: "backwards" }),
      );
    } else {
      const anim = slot.animate(FALL, {
        duration: 320,
        delay: (4 - i) * 70,
        easing: EASE,
        fill: "forwards",
      });
      motion.anims.push(anim);
      motion.swaps.push([slot, next]);
      anim.finished.then(
        () => {
          if (slot.parentNode === el) el.replaceChild(next, slot);
        },
        () => {},
      );
    }
  }
  if (motion.anims.length > 0) inFlight.set(el, motion);
}
