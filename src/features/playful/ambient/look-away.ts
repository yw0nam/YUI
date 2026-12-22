/** The Look-away rule: a cursor that stays near while her Mood or Closeness rejects it turns her gaze away. */

import type { Closeness, Posture } from "../../../contract";
import type { CursorSource, Vec2 } from "../../../io/window/pet/cursor-source";
import type { FaceLease, Renderer } from "../../../renderer";
import type { ActiveMood } from "../../../settings/mood/mood-store";
import type { PlayfulGate } from "../dispatcher/playful-gate";

export interface LookAwayDeps {
  playfulGate: Pick<PlayfulGate, "etiquetteAllows" | "canLookAway" | "markLookAway">;
  mood: { read(nowMs: number): ActiveMood | null };
  closeness: () => Closeness;
  clickThrough: () => boolean;
  availability: { isFree(): boolean };
  posture: () => Posture["state"];
  renderer: Pick<
    Renderer,
    | "getTapPoints"
    | "setGazeAversion"
    | "showFaceIfResting"
    | "showReactionMark"
    | "isAttentionActive"
    | "getCurrentMotion"
  >;
  now?: () => number;
}

export interface LookAway {
  /** Starts watching the shared cursor poll and the presses on her stage. */
  watch(cursor: Pick<CursorSource, "subscribe">, stage: EventTarget): void;
  dispose(): void;
}

/** Distance ratios of `charHpx`: enter just past the 0.18 tap radius, leave with hysteresis. */
const ENTER_RATIO = 0.22;
const LEAVE_RATIO = 0.34;
/** Longer than a crossing, shorter than the 300 ms pat hold. */
const DWELL_MS = 250;
/** As long as the longest speaking aversion (`speaking_avert_max_s`). */
const HOLD_MS = 2_200;
const YAW_DEG = 34;
/** Downward. */
const PITCH_DEG = -6;
const RECHECK_MS = 250;

type TapPoints = NonNullable<ReturnType<Renderer["getTapPoints"]>>;
type Approach = { state: "away" } | { state: "near"; since: number } | { state: "spent" };

export function createLookAway(deps: LookAwayDeps): LookAway {
  const now = deps.now ?? Date.now;
  let disposed = false;
  let watching = false;
  let possible = false;
  let cursor: Pick<CursorSource, "subscribe"> | null = null;
  let unsubscribe: (() => void) | null = null;
  let recheckTimer: ReturnType<typeof setInterval> | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let offPress: (() => void) | null = null;
  let approach: Approach = { state: "away" };
  let lastCursor: Vec2 | null = null;
  let running: { lease: FaceLease | null } | null = null;

  const canPerform = (): boolean => {
    const motion = deps.renderer.getCurrentMotion();
    const posture = deps.posture();
    return (
      deps.availability.isFree() &&
      (posture === "standing" || posture === "sitting") &&
      (motion?.kind === "ambient" || motion?.kind === "state") &&
      !deps.renderer.isAttentionActive()
    );
  };

  const readPossible = (): boolean => {
    if (!deps.playfulGate.etiquetteAllows() || deps.clickThrough()) return false;
    const mood = deps.mood.read(now())?.emotion_id;
    return mood === "angry" || mood === "embarrassed" || deps.closeness() === "distant";
  };

  function endLookAway(): void {
    if (running !== null) {
      const { lease } = running;
      running = null;
      deps.renderer.setGazeAversion(null);
      lease?.release();
    }
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  }

  function fire(side: number, at: number): void {
    deps.playfulGate.markLookAway(at);
    deps.renderer.setGazeAversion({ yawDeg: side * YAW_DEG, pitchDeg: PITCH_DEG });
    const embarrassed = deps.mood.read(at)?.emotion_id === "embarrassed";
    const lease = deps.renderer.showFaceIfResting({ id: embarrassed ? "embarrassed" : "angry" });
    if (lease !== null) deps.renderer.showReactionMark(embarrassed ? "blush" : "anger");
    running = { lease };
    holdTimer = setTimeout(() => {
      holdTimer = null;
      endLookAway();
    }, HOLD_MS);
    approach = { state: "spent" };
  }

  function distanceRatio(pos: Vec2, points: TapPoints): number {
    const closest = Math.min(
      points.head === null ? Infinity : Math.hypot(pos.x - points.head.x, pos.y - points.head.y),
      points.chest === null ? Infinity : Math.hypot(pos.x - points.chest.x, pos.y - points.chest.y),
    );
    return closest / points.charHpx;
  }

  function evaluate(pos: Vec2 | null): void {
    const points = pos === null ? null : deps.renderer.getTapPoints();
    const anchor = points === null ? null : (points.head ?? points.chest);
    if (pos === null || points === null || anchor === null) {
      endLookAway();
      approach = { state: "away" };
      return;
    }
    const ratio = distanceRatio(pos, points);
    if (running !== null && !canPerform()) endLookAway();
    const at = now();
    if (approach.state === "away") {
      if (ratio <= ENTER_RATIO) {
        approach =
          deps.playfulGate.canLookAway(at) && canPerform()
            ? { state: "near", since: at }
            : { state: "spent" };
      }
      return;
    }
    if (approach.state === "near") {
      if (ratio > LEAVE_RATIO) {
        approach = { state: "away" };
        return;
      }
      if (at - approach.since < DWELL_MS) return;
      if (readPossible() && deps.playfulGate.canLookAway(at) && canPerform()) {
        fire(pos.x >= anchor.x ? -1 : 1, at);
      } else {
        approach = { state: "spent" };
      }
      return;
    }
    if (ratio > LEAVE_RATIO) approach = { state: "away" };
  }

  function onPress(): void {
    endLookAway();
    // A press beside her spends the approach it begins; the next sample away from her clears it.
    approach = { state: "spent" };
  }

  function setPossible(next: boolean): void {
    if (next === possible) return;
    possible = next;
    if (next) {
      if (cursor !== null && unsubscribe === null) {
        unsubscribe = cursor.subscribe((pos) => {
          lastCursor = pos;
          evaluate(pos);
        });
      }
      return;
    }
    unsubscribe?.();
    unsubscribe = null;
    endLookAway();
    // A spent approach stays spent: the cursor may still be on her when this is possible again.
    if (approach.state === "near") approach = { state: "away" };
    lastCursor = null;
  }

  function recheck(): void {
    setPossible(readPossible());
    // Until the first sample arrives, where the cursor is stays unknown.
    if (lastCursor !== null) evaluate(lastCursor);
  }

  return {
    watch(nextCursor, stage) {
      if (disposed || watching) return;
      watching = true;
      cursor = nextCursor;
      offPress = () => stage.removeEventListener("pointerdown", onPress, true);
      stage.addEventListener("pointerdown", onPress, true);
      recheckTimer = setInterval(recheck, RECHECK_MS);
      setPossible(readPossible());
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      setPossible(false);
      if (recheckTimer !== null) clearInterval(recheckTimer);
      offPress?.();
    },
  };
}
