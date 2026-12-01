/** The staging player: plays one effects-only staging per relation shift in her pet window. */
import { prefersReducedMotion } from "../../../ambient/liveliness/tier1";
import type { Shift } from "../../../ambient/relation-shift/shift-detector";
import { ATTITUDES, type Attitude } from "../../../contract/types";
import { EASE_OUT, type Point, type StagingRun, seeded } from "./effect-kit";
import { STAGINGS, type StagingName } from "./transitions";
import "./staging.css";

export type { Point as StagingPoint } from "./effect-kit";

/** Where her head top and chest sit when the renderer has no answer, as fractions of the window. */
const HEAD_FALLBACK = { x: 0.5, y: 0.09 };
const CHEST_FALLBACK = { x: 0.5, y: 0.3 };
/** Reduced motion: the clearest frame fades in over 0.3 s and is gone at 2.4 s. */
const REDUCED_MS = 2400;
const REDUCED_IN = 300;
const REDUCED_OUT = 600;
/** A jump runs the step before at this speed and starts the destination at 70% of that run. */
const PREFIX_SPEED = 0.6;
const PREFIX_HANDOFF = 0.7;

const STEP = Object.fromEntries(
  (Object.keys(STAGINGS) as StagingName[]).map((name) => [
    `${STAGINGS[name].from}>${STAGINGS[name].to}`,
    name,
  ]),
) as Record<string, StagingName>;

interface Part {
  name: StagingName;
  off: number;
  spd: number;
}

/** The step into `to`, preceded by a quick run of the step before it when the shift crosses two or more attitudes. */
function planOf(shift: Shift): Part[] {
  const dir = ATTITUDES.indexOf(shift.to) > ATTITUDES.indexOf(shift.from) ? 1 : -1;
  const at = (k: number): Attitude => ATTITUDES[ATTITUDES.indexOf(shift.to) - k * dir]!;
  const main: Part = { name: STEP[`${at(1)}>${shift.to}`]!, off: 0, spd: 1 };
  if (shift.steps < 2) return [main];
  const prefix: Part = { name: STEP[`${at(2)}>${at(1)}`]!, off: 0, spd: PREFIX_SPEED };
  main.off = Math.round(STAGINGS[prefix.name].length * PREFIX_SPEED * PREFIX_HANDOFF);
  return [prefix, main];
}

export function createShiftStaging(deps: {
  /** The pet root: it carries `data-relation-shift` while a staging plays. */
  root: HTMLElement;
  /** `.yui-stage`: her canvas lives in it, and the shatter shakes it. */
  stage: HTMLElement;
  behind: HTMLElement;
  front: HTMLElement;
  /** The top of her head and her chest in the window's CSS px; a missing one falls back to a fixed place. */
  points: () => { head: Point | null; chest: Point | null } | null;
}): { play(shift: Shift): Promise<void>; cancel(): void; dispose(): void } {
  let running: {
    anims: Animation[];
    timer: ReturnType<typeof setTimeout>;
    end: () => void;
  } | null = null;
  let seq = 0;

  function cancel(): void {
    const run = running;
    if (!run) return;
    running = null;
    clearTimeout(run.timer);
    for (const anim of run.anims) anim.cancel();
    deps.front.replaceChildren();
    deps.behind.replaceChildren();
    deps.root.removeAttribute("data-relation-shift");
    run.end();
  }

  function play(shift: Shift): Promise<void> {
    cancel();
    const plan = planOf(shift);
    const reduced = prefersReducedMotion();
    const parts = reduced ? [{ ...plan[plan.length - 1]!, off: 0, spd: 1 }] : plan;
    const main = parts[parts.length - 1]!;
    const width = deps.front.clientWidth;
    const height = deps.front.clientHeight;
    const points = deps.points();
    const head = points?.head ?? { x: width * HEAD_FALLBACK.x, y: height * HEAD_FALLBACK.y };
    const chest = points?.chest ?? { x: width * CHEST_FALLBACK.x, y: height * CHEST_FALLBACK.y };
    const anims: Animation[] = [];
    let length = 0;
    for (const part of parts) {
      const staging = STAGINGS[part.name];
      const run: StagingRun = {
        name: part.name,
        front: deps.front,
        behind: deps.behind,
        width,
        height,
        head,
        chest,
        rim: reduced ? null : deps.stage.querySelector("canvas"),
        shake: reduced ? [] : [deps.stage, deps.front],
        reduced,
        id: `yui-shift-${++seq}`,
        random: seeded(part.name),
        off: part.off,
        spd: part.spd,
        anims,
      };
      staging.play(run);
      length = Math.max(length, part.off + staging.length * part.spd);
    }
    if (reduced) {
      // Hold the clearest frame still and only fade the two layers in and out.
      for (const anim of anims) {
        anim.pause();
        anim.currentTime = STAGINGS[main.name].hero;
      }
      length = REDUCED_MS;
      for (const layer of [deps.front, deps.behind]) {
        anims.push(
          layer.animate(
            [
              { opacity: 0, easing: EASE_OUT },
              { opacity: 1, offset: REDUCED_IN / REDUCED_MS },
              { opacity: 1, offset: 1 - REDUCED_OUT / REDUCED_MS, easing: EASE_OUT },
              { opacity: 0 },
            ],
            { duration: REDUCED_MS, fill: "both" },
          ),
        );
      }
    }
    deps.root.dataset.relationShift = main.name;
    return new Promise((end) => {
      running = { anims, end, timer: setTimeout(cancel, length) };
    });
  }

  return { play, cancel, dispose: cancel };
}
