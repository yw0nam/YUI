/** Her face owner: a last-wins stack of held faces, the face beneath, and the face hold. */

import type { EmotionId, EmotionRegistry } from "../../contract";
import type { EmotionCrossfade } from "./emotion-crossfade";
import type { RenderEmotionSignal } from "./emotion-resolver";

/** One held face. */
export interface FaceLease {
  /** Gives the face back now. No-op once given back. */
  release(): void;
  /** Gives the face back after the face hold; no-op while a hold is pending or once given back. */
  releaseAfterHold(): void;
}

export interface FaceLeases {
  /** Shows a face on top of the stack and returns the lease that gives it back. */
  show(signal: RenderEmotionSignal): FaceLease;
  /** The face she rests on while none is held; null rests on neutral. */
  setRest(rest: { id: EmotionId; weight: number } | null): void;
  /** How long releaseAfterHold waits before giving the face back. */
  setHoldMs(ms: number): void;
  setRegistry(registry: EmotionRegistry): void;
  onVrmLoaded(): void;
  dispose(): void;
}

export function createFaceLeases(_deps: { crossfade: EmotionCrossfade }): FaceLeases {
  const noopLease = (): FaceLease => ({ release() {}, releaseAfterHold() {} });
  return {
    show: noopLease,
    setRest() {},
    setHoldMs() {},
    setRegistry() {},
    onVrmLoaded() {},
    dispose() {},
  };
}
