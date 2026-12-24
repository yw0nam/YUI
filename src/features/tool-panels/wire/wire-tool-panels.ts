/** Draws what the panel state decides, and feeds it her posture, the switch, her hand and reduced motion. */
import { prefersReducedMotion } from "../../../ambient/liveliness/tier1";
import type { Posture } from "../../../contract";
import type { Dispatcher } from "../../../dispatcher/dispatcher";
import type { Renderer } from "../../../renderer";
import type { DominantHandSettingsStore } from "../../../settings/avatar/dominant-hand-settings";
import type { FlagSettingsStore } from "../../../settings/persisted-store";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import { createPanelState, type PanelState } from "../dispatcher/panel-state";

/** The panel state and its drawing side; built before the turn feed, which it serves. */
export function createToolPanels(deps: {
  renderer: Pick<Renderer, "setToolPanels" | "markToolPanelOutcome">;
  /** The status label, which draws no tool segment while panels show. */
  label: Pick<Surfaces, "setToolHidden">;
  inTurnReactionFree(): boolean;
}): PanelState {
  return createPanelState({
    inTurnReactionFree: deps.inTurnReactionFree,
    markOutcome: (kind, outcome) => deps.renderer.markToolPanelOutcome(kind, outcome),
    present(presentation) {
      deps.renderer.setToolPanels(presentation);
      deps.label.setToolHidden(presentation !== null);
    },
  });
}

/** Panels show while she stands or sits on a window, not in the armchair or any other posture. */
function panelsAllowed(posture: Posture): boolean {
  return (
    posture.state === "standing" || (posture.state === "sitting" && posture.seat !== "armchair")
  );
}

/** Follows her posture, the Show tool panels switch, her dominant hand and the OS reduced-motion preference. */
export function wireToolPanels(deps: {
  panels: PanelState;
  dispatcher: Pick<Dispatcher, "getBodyState" | "onPosture">;
  enabled: Pick<FlagSettingsStore, "get" | "subscribe">;
  hand: Pick<DominantHandSettingsStore, "get" | "subscribe">;
  register(teardown: () => void): void;
}): void {
  const { panels, dispatcher, enabled, hand, register } = deps;

  panels.setPostureAllows(panelsAllowed(dispatcher.getBodyState().posture));
  panels.setEnabled(enabled.get().enabled);
  panels.setHand(hand.get().hand);
  register(
    dispatcher.onPosture((posture) => {
      panels.setPostureAllows(panelsAllowed(posture));
    }),
  );
  register(
    enabled.subscribe(() => {
      panels.setEnabled(enabled.get().enabled);
    }),
  );
  register(
    hand.subscribe(() => {
      panels.setHand(hand.get().hand);
    }),
  );
  register(panels.dispose);

  panels.setReducedMotion(prefersReducedMotion());
  if (typeof matchMedia !== "function") return;
  const query = matchMedia("(prefers-reduced-motion: reduce)");
  const onChange = (): void => panels.setReducedMotion(query.matches);
  query.addEventListener("change", onChange);
  register(() => query.removeEventListener("change", onChange));
}
