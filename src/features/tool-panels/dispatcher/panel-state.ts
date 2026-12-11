/** The tool panels of a turn: which kinds ring, which one she holds, and what the renderer shows. */
import type { ToolActivity } from "../../../dispatcher/turn/turn-feed";
import type { ToolPanelsPresentation } from "../../../renderer";

export interface PanelState {
  /** A running, done or failed of a tool call, as the turn feed reports it. */
  activity(activity: ToolActivity): void;
  /** Speech started: she puts the panel in hand back. */
  speaking(): void;
  /** A turn ended; its panels go when it is the current turn. */
  turnOver(owner: string): void;
  /** A source went away; its turn's panels go. */
  sourceLost(source: string): void;
  setStanding(standing: boolean): void;
  setEnabled(enabled: boolean): void;
  setReducedMotion(reducedMotion: boolean): void;
}

export function createPanelState(_deps: {
  present(presentation: ToolPanelsPresentation | null): void;
}): PanelState {
  return {
    activity() {},
    speaking() {},
    turnOver() {},
    sourceLost() {},
    setStanding() {},
    setEnabled() {},
    setReducedMotion() {},
  };
}