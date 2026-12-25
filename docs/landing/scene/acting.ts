import type { Renderer } from "../../../src/renderer";

export type Cue =
  | "arrived"
  | "settled"
  | "searching"
  | "surprised"
  | "puzzled"
  | "solved"
  | "telling"
  | "pointing"
  | "offering"
  | "tapping"
  | "watching";
export type Reaction = "patted" | "riding";

export function createActing(renderer: Renderer): {
  act(cue: Cue | null): void;
  react(reaction: Reaction | null): void;
} {
  void renderer;
  return { act() {}, react() {} };
}
