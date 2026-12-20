/** Her face owner: a last-wins stack of held faces, the face beneath, and the face hold. */
// concept-owner: face-leases

import type { EmotionId, EmotionRegistry } from "../../contract";
import type { EmotionCrossfade } from "./emotion-crossfade";
import type { FaceVariant, RenderEmotionSignal } from "./emotion-resolver";

/** One held face. */
export interface FaceLease {
  /** Gives the face back now, revealing what is beneath over `revealMs`. No-op once given back; a caller replacing its face shows the new one first and then gives the old one back, or her face dips toward the face beneath for a frame. */
  release(revealMs?: number): void;
  /** Gives the face back after the face hold; no-op while a hold is pending or once given back. */
  releaseAfterHold(): void;
}

export interface FaceLeases {
  /** Shows a face on top of the stack and returns the lease that gives it back. */
  show(signal: RenderEmotionSignal): FaceLease;
  /** Shows the face beneath every held face: at once when none is held, else when they are given back. */
  showBeneath(signal: RenderEmotionSignal): FaceLease;
  /** Shows the face only while none but a face shown beneath is held, so a face someone else holds wins; null when one is held. */
  showIfResting(signal: RenderEmotionSignal): FaceLease | null;
  /** The face she rests on while none is held; null rests on neutral. */
  setRest(rest: { id: EmotionId; weight: number } | null): void;
  /** How long releaseAfterHold waits before giving the face back. */
  setHoldMs(ms: number): void;
  setRegistry(registry: EmotionRegistry): void;
  onVrmLoaded(): void;
  dispose(): void;
}

/** A revealed face or rest takes the same 1000 ms every ease to rest took. */
const REVEAL_MS = 1000;

interface HeldFace {
  signal: RenderEmotionSignal;
  /** Candidate chosen when the face was shown, reused on reveals and VRM reloads. */
  variant: FaceVariant | null;
  timer: ReturnType<typeof setTimeout> | null;
  held: boolean;
  /** Shown by showBeneath: yields to every other face. */
  beneath: boolean;
}

export function createFaceLeases(deps: { crossfade: EmotionCrossfade }): FaceLeases {
  const { crossfade } = deps;
  /** Newest last. */
  const held: HeldFace[] = [];
  let rest: { id: EmotionId; weight: number } | null = null;
  let holdMs = 0;

  function showRest(transition_ms: number): void {
    crossfade.setEmotion(
      rest
        ? { id: rest.id, intensity: rest.weight, transition_ms, variant: "base" }
        : { id: "neutral", transition_ms, variant: "base" },
    );
  }

  /** The face's signal with its pinned candidate, so a reveal never re-rolls a variant. */
  function pinnedSignal(face: HeldFace, transition_ms?: number): RenderEmotionSignal {
    const base =
      face.variant === null ? { ...face.signal } : { ...face.signal, variant: face.variant };
    return transition_ms === undefined ? base : { ...base, transition_ms };
  }

  /** Re-shows a held face on its pinned candidate, keeping the pin when the current model lacks it. */
  function reapply(face: HeldFace, transition_ms?: number): void {
    const chosen = crossfade.setEmotion(pinnedSignal(face, transition_ms));
    if (face.variant === null) face.variant = chosen;
  }

  function reveal(revealMs: number = REVEAL_MS): void {
    const top = held.at(-1);
    if (top) {
      reapply(top, revealMs);
      return;
    }
    showRest(revealMs);
  }

  function giveBack(face: HeldFace, revealMs: number = REVEAL_MS): void {
    if (!face.held) return;
    face.held = false;
    if (face.timer !== null) {
      clearTimeout(face.timer);
      face.timer = null;
    }
    const index = held.indexOf(face);
    if (index < 0) return;
    const wasTop = index === held.length - 1;
    held.splice(index, 1);
    if (wasTop) reveal(revealMs);
  }

  function pushFace(signal: RenderEmotionSignal, beneath = false): FaceLease {
    const variant = crossfade.setEmotion(signal);
    const face: HeldFace = { signal, variant, timer: null, held: true, beneath };
    held.push(face);
    return leaseOf(face);
  }

  function leaseOf(face: HeldFace): FaceLease {
    return {
      release: (revealMs?: number) => giveBack(face, revealMs ?? REVEAL_MS),
      releaseAfterHold: () => {
        if (!face.held || face.timer !== null) return;
        face.timer = setTimeout(() => giveBack(face), holdMs);
      },
    };
  }

  return {
    show: (signal) => pushFace(signal),
    showBeneath(signal) {
      if (held.length === 0) return pushFace(signal, true);
      const face: HeldFace = { signal, variant: null, timer: null, held: true, beneath: true };
      held.unshift(face);
      return leaseOf(face);
    },
    showIfResting(signal) {
      if (held.some((face) => !face.beneath)) return null;
      return pushFace(signal);
    },
    setRest(next) {
      rest = next ? { id: next.id, weight: Math.min(1, Math.max(0, next.weight)) } : null;
      if (held.length === 0) reveal();
    },
    setHoldMs(ms) {
      holdMs = ms;
    },
    setRegistry(registry) {
      crossfade.setRegistry(registry);
      if (held.length === 0 && rest) showRest(REVEAL_MS);
    },
    onVrmLoaded() {
      crossfade.onVrmLoaded();
      const top = held.at(-1);
      if (top) reapply(top);
      else if (rest) showRest(REVEAL_MS);
    },
    dispose() {
      for (const face of held) {
        face.held = false;
        if (face.timer !== null) clearTimeout(face.timer);
      }
      held.length = 0;
    },
  };
}
