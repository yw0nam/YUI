/** The staging player: plays one effects-only staging per relation shift in her pet window. */
import { prefersReducedMotion } from "../../../../ambient/liveliness/tier1";
import { ATTITUDES, type Attitude } from "../../../../contract/types";
import type { Shift } from "../../ambient/shift-detector";
import { type StagingReads, stagingAnchors } from "./anchors";
import { EASE_OUT, type StagingRun, seeded } from "./staging-primitives";
import { STAGINGS, type StagingName } from "./transitions";
import "./staging.css";

export type { StagingReads } from "./anchors";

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
  delayMs: number;
  speed: number;
}

/** The step into `to`, preceded by a quick run of the step before it when the shift crosses two or more attitudes. */
function planOf(shift: Shift): Part[] {
  const dir = ATTITUDES.indexOf(shift.to) > ATTITUDES.indexOf(shift.from) ? 1 : -1;
  const attitudeStepsBack = (k: number): Attitude =>
    ATTITUDES[ATTITUDES.indexOf(shift.to) - k * dir]!;
  const main: Part = { name: STEP[`${attitudeStepsBack(1)}>${shift.to}`]!, delayMs: 0, speed: 1 };
  if (shift.steps < 2) return [main];
  const prefix: Part = {
    name: STEP[`${attitudeStepsBack(2)}>${attitudeStepsBack(1)}`]!,
    delayMs: 0,
    speed: PREFIX_SPEED,
  };
  main.delayMs = Math.round(STAGINGS[prefix.name].length * PREFIX_SPEED * PREFIX_HANDOFF);
  return [prefix, main];
}

export function createShiftStaging(deps: {
  /** The pet root: it carries `data-relation-shift` while a staging plays. */
  root: HTMLElement;
  /** `.yui-stage`: her canvas lives in it, and the shatter shakes it. */
  stage: HTMLElement;
  behind: HTMLElement;
  front: HTMLElement;
  /** What the renderer reads of her when a staging starts. */
  points: () => StagingReads;
}): { play(shift: Shift): Promise<void>; cancel(): void; dispose(): void } {
  let running: {
    anims: Animation[];
    timer: ReturnType<typeof setTimeout>;
    end: () => void;
  } | null = null;
  let seq = 0;

  function cancel(): void {
    const current = running;
    if (!current) return;
    running = null;
    clearTimeout(current.timer);
    for (const anim of current.anims) anim.cancel();
    deps.front.replaceChildren();
    deps.behind.replaceChildren();
    deps.root.removeAttribute("data-relation-shift");
    current.end();
  }

  function play(shift: Shift): Promise<void> {
    cancel();
    const plan = planOf(shift);
    const reduced = prefersReducedMotion();
    const parts = reduced ? [{ ...plan[plan.length - 1]!, delayMs: 0, speed: 1 }] : plan;
    const main = parts[parts.length - 1]!;
    const width = deps.front.clientWidth;
    const height = deps.front.clientHeight;
    const { head, chest } = stagingAnchors(deps.points(), { width, height });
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
        delayMs: part.delayMs,
        speed: part.speed,
        anims,
      };
      staging.play(run);
      length = Math.max(length, part.delayMs + staging.length * part.speed);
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
