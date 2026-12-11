/** Join, leave, mid-exit resume, and ring opacity/scale fades on DESIGN.md's surface curve. */

import { TOOL_KINDS, type ToolKind } from "../../contract";
import { inverseSurfaceEase, surfaceEase } from "./easing";
import type { ToolPanelsPresentation } from "./presentation";

/** Join and leave fade duration in seconds (200 ms). */
const SURFACE_FADE_S = 0.2;
const JOIN_START_SCALE = 0.95;
const ACTIVE_PANEL_ALPHA = 0.96;
const ORBIT_PANEL_ALPHA = 0.9;
const MARKED_PANEL_ALPHA = 0.99;
const DIMMED_UNMARKED_ALPHA = 0.72;
export const VISIBLE_ALPHA_THRESHOLD = 0.012;

export interface FadeStepResult {
  readonly ringAlpha: number;
  readonly ringVisible: boolean;
  readonly anyVisible: boolean;
  readonly exitCompleted: boolean;
}

export interface PanelFadeState {
  syncPresentation(presentation: ToolPanelsPresentation | null): {
    resumedFromExit: boolean;
    clearedImmediately: boolean;
    droppedKinds: ToolKind[];
  };
  step(dt: number): FadeStepResult;
  joinScale(kind: ToolKind, reducedMotion: boolean): number;
  panelOpacity(kind: ToolKind, active: boolean, marked: boolean, anyMarked: boolean): number;
  isExiting(): boolean;
  isFading(): boolean;
  reset(): void;
}

interface SlotFade {
  readonly kind: ToolKind;
  joined: boolean;
  progress: number;
}

/** Ease-out exit opacity as `exitProgress` falls linearly from 1 to 0. */
const exitAlpha = (exitProgress: number): number => 1 - surfaceEase(1 - exitProgress);

/** Tracks per-panel join progress and overall 200 ms exit fade with smooth mid-exit resume. */
export function createPanelFadeState(): PanelFadeState {
  const slots: SlotFade[] = TOOL_KINDS.map((kind) => ({ kind, joined: false, progress: 0 }));
  const byKind = new Map<ToolKind, SlotFade>(slots.map((slot) => [slot.kind, slot]));
  const stepResult = {
    ringAlpha: 0,
    ringVisible: false,
    anyVisible: false,
    exitCompleted: false,
  };
  let ringFade = 0;
  let exiting = false;
  let exitProgress = 0;

  function resetSlot(slot: SlotFade): void {
    slot.joined = false;
    slot.progress = 0;
  }

  function hasAnyJoined(): boolean {
    for (const slot of slots) {
      if (slot.joined) return true;
    }
    return false;
  }

  function hasAnyVisible(): boolean {
    for (const slot of slots) {
      if (slot.joined && slot.progress > 0) return true;
    }
    return false;
  }

  function reset(): void {
    exiting = false;
    exitProgress = 0;
    ringFade = 0;
    for (const slot of slots) resetSlot(slot);
  }

  return {
    syncPresentation(presentation) {
      const droppedKinds: ToolKind[] = [];
      if (presentation === null || presentation.kinds.length === 0) {
        if (hasAnyVisible()) {
          if (!exiting) {
            exiting = true;
            exitProgress = 1;
          }
          return { resumedFromExit: false, clearedImmediately: false, droppedKinds };
        }
        reset();
        return { resumedFromExit: false, clearedImmediately: true, droppedKinds };
      }

      const kindSet = new Set(presentation.kinds);
      let resumedFromExit = false;
      if (exiting) {
        const onScreen = exitAlpha(exitProgress);
        resumedFromExit = true;
        exiting = false;
        exitProgress = 0;
        ringFade = inverseSurfaceEase(onScreen);
        for (const slot of slots) {
          if (slot.joined && kindSet.has(slot.kind)) {
            slot.progress = inverseSurfaceEase(onScreen * surfaceEase(slot.progress));
          } else {
            if (slot.joined) droppedKinds.push(slot.kind);
            resetSlot(slot);
          }
        }
      }

      for (const slot of slots) {
        const wantJoined = kindSet.has(slot.kind);
        if (wantJoined && !slot.joined) {
          slot.joined = true;
          slot.progress = 0;
        } else if (!wantJoined && slot.joined) {
          resetSlot(slot);
          droppedKinds.push(slot.kind);
        }
      }

      return { resumedFromExit, clearedImmediately: false, droppedKinds };
    },

    step(dt) {
      let exitCompleted = false;
      if (exiting) {
        exitProgress = Math.max(0, exitProgress - dt / SURFACE_FADE_S);
        if (exitProgress === 0) {
          reset();
          exitCompleted = true;
        }
      } else if (hasAnyJoined()) {
        ringFade = Math.min(1, ringFade + dt / SURFACE_FADE_S);
        for (const slot of slots) {
          if (slot.joined && slot.progress < 1) {
            slot.progress = Math.min(1, slot.progress + dt / SURFACE_FADE_S);
          }
        }
      } else {
        ringFade = 0;
      }

      const anyVisible = hasAnyJoined() || exiting;
      stepResult.ringAlpha = exiting ? exitAlpha(exitProgress) : surfaceEase(ringFade);
      stepResult.ringVisible = anyVisible;
      stepResult.anyVisible = anyVisible;
      stepResult.exitCompleted = exitCompleted;
      return stepResult;
    },

    joinScale(kind, reducedMotion) {
      if (reducedMotion) return 1;
      const slot = byKind.get(kind);
      if (!slot?.joined) return 1;
      return JOIN_START_SCALE + (1 - JOIN_START_SCALE) * surfaceEase(slot.progress);
    },

    panelOpacity(kind, active, marked, anyMarked) {
      const slot = byKind.get(kind);
      if (!slot?.joined) return 0;
      const easedJoin = surfaceEase(slot.progress);
      const globalAlpha = exiting ? exitAlpha(exitProgress) : 1;
      let baseAlpha = active ? ACTIVE_PANEL_ALPHA : ORBIT_PANEL_ALPHA;
      if (marked) baseAlpha = MARKED_PANEL_ALPHA;
      else if (anyMarked) baseAlpha = DIMMED_UNMARKED_ALPHA;
      return baseAlpha * globalAlpha * easedJoin;
    },

    isExiting: () => exiting,

    isFading() {
      if (exiting && exitProgress > 0) return true;
      for (const slot of slots) {
        if (slot.joined && slot.progress < 1) return true;
      }
      return false;
    },

    reset,
  };
}
