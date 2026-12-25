import type { Renderer } from "../../../src/renderer";
import type { Body } from "../her/body";

/** The Entrance as it runs: its stop signal and the promise that settles when it has ended. */
export interface Entrance {
  stop: AbortController;
  done: Promise<void>;
}

export interface GrabDeps {
  handle: HTMLElement;
  body: Pick<Body, "posture" | "grab" | "dragTo" | "release" | "seat">;
  renderer: Pick<Renderer, "playMotion" | "showFace">;
  /** The Entrance that may still run, if any. */
  entrance: () => Entrance | null;
  /** The terminal's seat point x on the page. */
  seatAt: () => number;
}

export interface Grab {
  /** What Enter does: seats her at the terminal's seat point. */
  seat(): void;
}

export function createGrab(_deps: GrabDeps): Grab {
  return { seat() {} };
}
