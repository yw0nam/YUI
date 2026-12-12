/** Reaction marks — the question mark and the light bulb beside her head while tool panels show, drawn like the ring line on the tool panels' layer. */

import type { VRM } from "@pixiv/three-vrm";
import type * as THREE from "three";
import type { Hand } from "./presentation";
import type { ThemeSource } from "./theme";

/** The side of her head a mark takes, judged by her hands. */
type MarkSide = "free" | "held";

export type MarkKind = "question" | "bulb";

export interface ReactionMarks {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  /** Shows one mark on a side relative to her hand; replaces the one showing. */
  show(kind: MarkKind, side: MarkSide): void;
  hide(): void;
  setHand(hand: Hand): void;
  setReducedMotion(reduced: boolean): void;
  step(dt: number, camera: THREE.PerspectiveCamera): void;
  /** True while a mark fades in or out or its rays draw. */
  isAnimating(): boolean;
  dispose(): void;
}

export function createReactionMarks(_scene: THREE.Scene, _theme: ThemeSource): ReactionMarks {
  return {
    onVrmLoaded() {},
    onVrmDisposed() {},
    show() {},
    hide() {},
    setHand() {},
    setReducedMotion() {},
    step() {},
    isAnimating: () => false,
    dispose() {},
  };
}
