import type { ScreenRect } from "../../../src/contract";
import type { BottomEdgeDeps } from "../../../src/features/entrance";
import type { Box } from "./box";

export interface EnterDeps {
  box: Box;
  renderer: BottomEdgeDeps["renderer"];
  page(): ScreenRect;
  reducedMotion?: () => boolean;
  signal: AbortSignal;
}

export async function enter(_deps: EnterDeps): Promise<void> {}
