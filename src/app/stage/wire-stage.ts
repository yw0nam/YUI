/** Wiring bound to the stage element and the renderer's view of it. */

import { prefersReducedMotion } from "../../ambient/liveliness/tier1";
import type { HitTestKnobs } from "../../config/validators/avatar/types";
import type { CursorSource } from "../../io/window/pet/cursor-source";
import { createHitTestController, type HitTestController } from "../../io/window/pet/hit-test";
import { overSelectors } from "../../io/window/pet/over-selectors";
import type { Renderer } from "../../renderer";
import type { DominantHandSettingsStore } from "../../settings/avatar/dominant-hand-settings";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import { INTERACTIVE_OVERLAY_SELECTORS } from "../../ui/surfaces/interactive-overlay";

export function wireHitTest(deps: {
  root: HTMLElement;
  renderer: Pick<Renderer, "hitTest">;
  cursor: CursorSource;
  getConfig: () => HitTestKnobs;
  passthrough?: boolean;
  createHitTest?: typeof createHitTestController;
}): HitTestController {
  const { root, renderer, cursor, getConfig } = deps;
  const hitTest = (deps.createHitTest ?? createHitTestController)({
    cursor,
    isOverInteractive: (xClient, yClient, marginPx) =>
      renderer.hitTest(xClient, yClient) ||
      overSelectors(root, INTERACTIVE_OVERLAY_SELECTORS, xClient, yClient, marginPx),
    moveTarget: window,
    getConfig,
  });
  if (deps.passthrough) hitTest.setPassthrough(true);
  hitTest.start();
  return hitTest;
}

export function wireGaze(deps: {
  renderer: Pick<Renderer, "setGazeEnabled" | "setGazeCursor" | "setReducedMotion">;
  gazeSettings: Pick<FlagSettingsStore, "get" | "subscribe">;
  cursor: Pick<CursorSource, "subscribe">;
  register: (teardown: () => void) => void;
}): { holdDisabled(holder: string): () => void } {
  const { renderer, gazeSettings, cursor, register } = deps;
  let stopGaze: (() => void) | null = null;
  const applyGazeEnabled = (enabled: boolean): void => {
    renderer.setGazeEnabled(enabled);
    if (enabled) {
      stopGaze ??= cursor.subscribe((point) => renderer.setGazeCursor(point));
    } else {
      stopGaze?.();
      stopGaze = null;
      renderer.setGazeCursor(null);
    }
  };
  let disposed = false;
  // Every caller that asked for the gaze off; it follows the user's setting only while none does.
  const disabledHolders = new Set<symbol>();
  const sync = (): void => {
    if (disposed) return;
    applyGazeEnabled(gazeSettings.get().enabled && disabledHolders.size === 0);
  };
  sync();
  register(() => {
    disposed = true;
    disabledHolders.clear();
    stopGaze?.();
    stopGaze = null;
  });
  register(gazeSettings.subscribe(() => sync()));
  renderer.setReducedMotion(prefersReducedMotion());
  if (typeof matchMedia === "function") {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (): void => renderer.setReducedMotion(query.matches);
    query.addEventListener("change", onChange);
    register(() => query.removeEventListener("change", onChange));
  }
  return {
    holdDisabled(holder: string): () => void {
      if (disposed) return () => {};
      const token = Symbol(holder);
      disabledHolders.add(token);
      sync();
      let released = false;
      return () => {
        if (released || disposed) return;
        released = true;
        disabledHolders.delete(token);
        sync();
      };
    },
  };
}

/** Syncs device-wide Reaction marks visibility and preferred hand side to the renderer. */
export function wireReactionMarks(deps: {
  renderer: Pick<Renderer, "setReactionMarksEnabled" | "setReactionMarksHand">;
  reactionMarksSettings: Pick<FlagSettingsStore, "get" | "subscribe">;
  dominantHandSettings: Pick<DominantHandSettingsStore, "get" | "subscribe">;
  register: (teardown: () => void) => void;
}): void {
  const { renderer, reactionMarksSettings, dominantHandSettings, register } = deps;
  const syncEnabled = (): void =>
    renderer.setReactionMarksEnabled(reactionMarksSettings.get().enabled);
  const syncHand = (): void => renderer.setReactionMarksHand(dominantHandSettings.get().hand);
  syncEnabled();
  syncHand();
  register(reactionMarksSettings.subscribe(syncEnabled));
  register(dominantHandSettings.subscribe(syncHand));
}
