import type { ScreenRect } from "../../../src/contract";
import { type BottomEdgeDeps, createBottomEdgeEntrance } from "../../../src/features/entrance";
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

export async function enter(deps: EnterDeps): Promise<void> {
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
