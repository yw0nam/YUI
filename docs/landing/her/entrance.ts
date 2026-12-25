import { prefersReducedMotion } from "../../../src/ambient/liveliness/tier1";
import type { ScreenRect } from "../../../src/contract";
import { type BottomEdgeDeps, createBottomEdgeEntrance } from "../../../src/features/entrance";
import { clampToWorkArea } from "../../../src/io/window/geometry/screen-geometry";
import { avatar } from "./assets";
import type { Box } from "./box";

export interface EnterDeps {
  box: Box;
  renderer: BottomEdgeDeps["renderer"];
  page(): ScreenRect;
  reducedMotion?: () => boolean;
  signal: AbortSignal;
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
