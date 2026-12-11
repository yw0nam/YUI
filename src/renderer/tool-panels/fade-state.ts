/** Join, leave, mid-exit resume, and ring opacity/scale fades on DESIGN.md's surface curve. */

import { TOOL_KINDS, type ToolKind } from "../../contract";
import { surfaceEase } from "./easing";
import type { ToolPanelsPresentation } from "./presentation";

/** Join and leave fade duration in seconds (200 ms). */
const SURFACE_FADE_S = 0.2;
const JOIN_START_SCALE = 0.95;
const ACTIVE_PANEL_ALPHA = 0.96;
const ORBIT_PANEL_ALPHA = 0.9;
const MARKED_PANEL_ALPHA = 0.99;
const DIMMED_UNMARKED_ALPHA = 0.72;
const VISIBLE_ALPHA_THRESHOLD = 0.012;

export interface PanelVisualFade {
  readonly opacity: number;
  readonly visible: boolean;
  readonly scaleFactor: number;
}

export interface FadeStepResult {
  readonly ringAlpha: number;
  readonly ringVisible: boolean;
  readonly anyVisible: boolean;
  readonly exitCompleted: boolean;
}

export interface PanelFadeState {
  syncPresentation(presentation: ToolPanelsPresentation | null): {
    resumedFromExit: boolean;
    droppedKinds: ToolKind[];
  };
  step(dt: number): FadeStepResult;
  panelFade(
    kind: ToolKind,
    opts: { active: boolean; marked: boolean; anyMarked: boolean; reducedMotion: boolean },
  ): PanelVisualFade;
  isExiting(): boolean;
  isFading(): boolean;
  reset(): void;
}

interface SlotFade {
  joined: boolean;
  progress: number;
}

/** Tracks per-panel join progress and overall 200 ms exit fade with smooth mid-exit resume. */
export function createPanelFadeState(): PanelFadeState {
  const byKind = new Map<ToolKind, SlotFade>(
    TOOL_KINDS.map((kind) => [kind, { joined: false, progress: 0 }]),
  );
  let ringFade = 0;
  let exiting = false;
  let exitProgress = 0;

  function resetSlot(slot: SlotFade): void {
    slot.joined = false;
    slot.progress = 0;
  }

  function reset(): void {
    exiting = false;
    exitProgress = 0;
    ringFade = 0;
    for (const slot of byKind.values()) resetSlot(slot);
  }

  return {
    syncPresentation(presentation) {
      const droppedKinds: ToolKind[] = [];
      if (presentation === null || presentation.kinds.length === 0) {
        const anyVisible = [...byKind.values()].some((s) => s.joined && s.progress > 0);
        if (anyVisible && !exiting) {
          exiting = true;
          exitProgress = 1;
        } else if (!anyVisible) {
          reset();
        }
        return { resumedFromExit: false, droppedKinds };
      }

      const kindSet = new Set(presentation.kinds);
      let resumedFromExit = false;
      if (exiting) {
        const carry = exitProgress;
        resumedFromExit = true;
        exiting = false;
        exitProgress = 0;
        ringFade = carry;
        for (const [kind, slot] of byKind) {
          if (slot.joined && kindSet.has(kind)) {
            slot.progress = Math.min(slot.progress, carry);
          } else {
            if (slot.joined) droppedKinds.push(kind);
            resetSlot(slot);
          }
        }
      }

      for (const [kind, slot] of byKind) {
        const wantJoined = kindSet.has(kind);
        if (wantJoined && !slot.joined) {
          slot.joined = true;
          slot.progress = 0;
        } else if (!wantJoined && slot.joined) {
          resetSlot(slot);
          droppedKinds.push(kind);
        }
      }

      return { resumedFromExit, droppedKinds };
    },

    step(dt) {
      let exitCompleted = false;
      if (exiting) {
        exitProgress = Math.max(0, exitProgress - dt / SURFACE_FADE_S);
        if (exitProgress === 0) {
          reset();
          exitCompleted = true;
        }
      } else {
        const anyJoined = [...byKind.values()].some((s) => s.joined);
        if (anyJoined) {
          ringFade = Math.min(1, ringFade + dt / SURFACE_FADE_S);
          for (const slot of byKind.values()) {
            if (slot.joined && slot.progress < 1) {
              slot.progress = Math.min(1, slot.progress + dt / SURFACE_FADE_S);
            }
          }
        } else {
          ringFade = 0;
        }
      }

      const anyJoined = [...byKind.values()].some((s) => s.joined);
      const ringAlpha = exiting ? surfaceEase(exitProgress) : surfaceEase(ringFade);
      return {
        ringAlpha,
        ringVisible: anyJoined || exiting,
        anyVisible: anyJoined || exiting,
        exitCompleted,
      };
    },

    panelFade(kind, opts) {
      const slot = byKind.get(kind);
      if (!slot?.joined) {
        return { opacity: 0, visible: false, scaleFactor: 1 };
      }
      const easedJoin = surfaceEase(slot.progress);
      const globalAlpha = exiting ? surfaceEase(exitProgress) : 1;
      let baseAlpha = opts.active ? ACTIVE_PANEL_ALPHA : ORBIT_PANEL_ALPHA;
      if (opts.marked) baseAlpha = MARKED_PANEL_ALPHA;
      else if (opts.anyMarked) baseAlpha = DIMMED_UNMARKED_ALPHA;
      const opacity = baseAlpha * globalAlpha * easedJoin;
      const scaleFactor = opts.reducedMotion
        ? 1
        : JOIN_START_SCALE + (1 - JOIN_START_SCALE) * easedJoin;
      return {
        opacity,
        visible: opacity > VISIBLE_ALPHA_THRESHOLD,
        scaleFactor,
      };
    },

    isExiting: () => exiting,

    isFading() {
      if (exiting && exitProgress > 0) return true;
      for (const slot of byKind.values()) {
        if (slot.joined && slot.progress < 1) return true;
      }
      return false;
    },

    reset,
  };
}
