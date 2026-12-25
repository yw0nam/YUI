import type { Renderer } from "../../../src/renderer";
import type { Reaction } from "./acting";

export interface PatDeps {
  handle: HTMLElement;
  renderer: Pick<Renderer, "getTapPoints" | "onTick">;
  acting: { react(reaction: Reaction | null): void };
  /** Whether a press on her counts as a pat now. */
  enabled(): boolean;
  speak(): void;
}

/** A press held on her while she sits, or Enter on her handle, is a pat. */
export function createPat(deps: PatDeps): void {
  void deps;
}
