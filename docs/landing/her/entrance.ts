import { prefersReducedMotion } from "../../../src/ambient/liveliness/tier1";
import type { ScreenRect } from "../../../src/contract";
import { type BottomEdgeDeps, createBottomEdgeEntrance } from "../../../src/features/entrance";
import { clampToWorkArea } from "../../../src/io/window/geometry/screen-geometry";
import type { Renderer } from "../../../src/renderer";
import { avatar } from "./assets";
import type { Box } from "./box";

/** When her feet are down in entrance_pop.vrma: her hips stop rising and falling from here. */
const POP_LANDS_S = 1.3;
/** entrance_peek: her hips start to slip down at 4.77 s of 5.53 s. */
const PEEK_SLIP_S = 4.77;

/** The Entrance as it runs: its stop signal and the promise that settles when it has ended. */
export interface Entrance {
  stop: AbortController;
  done: Promise<void>;
}

export interface FeetWatchDeps {
  renderer: Pick<Renderer, "onTick" | "getCurrentMotion" | "getCurrentMotionTime">;
  done: Promise<void>;
  /** Shows her when the peek clip has started. */
  onReveal(): void;
  /** The Entrance has ended, however it ended. */
  onEnd(): void;
  /** The peek clip slipped down and she takes the terminal with her. */
  onSlip?(): void;
}

/** Resolves when her feet are down, or when the Entrance ends first. */
export function watchFeetDown({
  renderer,
  done,
  onReveal,
  onEnd,
  onSlip,
}: FeetWatchDeps): Promise<void> {
  return new Promise<void>((landed) => {
    let slipped = false;
    const off = renderer.onTick(() => {
      const clip = renderer.getCurrentMotion()?.id,
        time = renderer.getCurrentMotionTime() ?? 0;
      if (clip === "entrance_peek" && time > 0) onReveal();
      if (clip === "entrance_peek" && time >= PEEK_SLIP_S && !slipped) {
        slipped = true;
        onSlip?.();
      }
      if (clip === "entrance_pop" && time >= POP_LANDS_S) landed();
    });
    void done.finally(() => {
      onEnd();
      off();
      landed();
    });
  });
}

export interface EnterDeps {
  box: Box;
  renderer: BottomEdgeDeps["renderer"];
  page(): ScreenRect;
  reducedMotion?: () => boolean;
  signal: AbortSignal;
  /** Under reduced motion she stands on the floor and the terminal goes at once. */
  onSlip?(): void;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function standOnFloor(deps: EnterDeps): void {
  const rect = deps.box.rect();
  const page = deps.page();
  const share = deps.renderer.getFrameFit(rect.width, rect.height, 0)?.feetShare ?? 1;
  const x = Math.round(
    clampToWorkArea(rect.x, 0, Math.min(rect.width, page.width), 0, page.x, 0, page.width, 0).x,
  );
  void deps.box.setFrame({
    x,
    y: Math.round(page.y + page.height - share * rect.height),
    width: rect.width,
    height: rect.height,
  });
}

export async function enter(deps: EnterDeps): Promise<void> {
  if (deps.signal.aborted) return;
  if ((deps.reducedMotion ?? prefersReducedMotion)()) {
    standOnFloor(deps);
    deps.onSlip?.();
    return;
  }
  const page = deps.page();
  const monitor = { bounds: page, workArea: page, scaleFactor: 1 };
  const variant = createBottomEdgeEntrance({
    screenWindow: () => deps.box,
    renderer: deps.renderer,
    getConfig: () => avatar.entrance,
    refitTo: async () => {
      await nextFrame();
      await nextFrame();
    },
    revealStage: () => {},
  });
  await variant.play(monitor, deps.signal);
}
