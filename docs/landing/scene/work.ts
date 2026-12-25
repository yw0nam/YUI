import type { ToolKind } from "../../../src/contract";
import type { Renderer } from "../../../src/renderer";
import { wait } from "../shared/clock";
import { reduced } from "../shared/dom";

/** The panels she works on, in order, and how long she holds each. */
const SHIFT: readonly [ToolKind, number][] = [
  ["terminal", 3600],
  ["files", 2400],
  ["terminal", 1800],
];

/** Scene 5: the panels gather, she works through her shift, and the test run ends well. */
export async function work(renderer: Pick<Renderer, "setToolPanels" | "markToolPanelOutcome">) {
  const panels = (kinds: ToolKind[], held: ToolKind | null) =>
    renderer.setToolPanels({
      kinds,
      held,
      reducedMotion: reduced,
      hand: "right",
      puzzle: "none",
      lookAtListener: false,
    });
  panels(["terminal", "files"], null);
  await wait(500);
  for (const [kind, ms] of SHIFT) {
    panels(["terminal", "files"], kind);
    await wait(reduced ? ms / 2 : ms);
  }
  renderer.markToolPanelOutcome("terminal", "done");
  await wait(700);
  renderer.setToolPanels(null);
}
