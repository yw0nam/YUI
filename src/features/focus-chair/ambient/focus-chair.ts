/** The Focus chair rule: when a Focus seats her in the armchair, and when she dozes, wakes and stands. */

import type { ArmchairRest, Renderer } from "../../../renderer";

export interface FocusChairDeps {
  isFocusOn(): boolean;
  /** Standing free with only an ambient motion playing, so a new one cuts nothing (CharacterAvailability.canStartMotion). */
  canStartMotion(): boolean;
  /** No turn runs and no speech is owed (CharacterAvailability.isConversationFree). */
  isConversationFree(): boolean;
  isEntranceRunning(): boolean;
  /** Her stage, where a press on her lands. */
  stage: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  /** A line from the backend opens in her bubble, voice on or off. */
  onLineStart(listener: () => void): () => void;
  renderer: Pick<Renderer, "setArmchair" | "onArmchair">;
  pushSit(): void;
  pushLeave(): void;
  holdGazeDisabled(holder: string): () => void;
  reducedMotion(): boolean;
  now?: () => number;
}

/** Her last doze in the chair, in epoch ms. */
export interface Doze {
  since: number;
  /** Null while she dozes. */
  wokeAt: number | null;
  depth: "light" | "deep";
}

export interface FocusChair {
  /** Null before her first doze and once she leaves the chair. */
  doze(): Doze | null;
  /** How deep she dozes, or dozed up to a moment ago; null while she is up or out of the chair. */
  dozeDepth(): "light" | "deep" | null;
  onAwake(listener: (depth: "light" | "deep" | null) => void): () => void;
  dispose(): void;
}

/** The Notepad rule's pace: a change shows within a blink. */
const TICK_MS = 250;
/** Long enough for a landing or a hand-back to idle to pass before the chair shows. */
const SETTLE_MS = 1_500;
/** Soon enough that a short quiet stretch of one Focus shows the doze. */
const LIGHT_DOZE_MS = 2 * 60_000;
/** Late enough that a pause to read or think does not sink her this far. */
const DEEP_DOZE_MS = 5 * 60_000;
/** Long enough for a turn whose lock is granted after the tick that woke her, and shorter than either wake clip. */
const JUST_WOKE_MS = 1_000;

export function createFocusChair(deps: FocusChairDeps): FocusChair {
  const now = deps.now ?? Date.now;
  /** The renderer was asked to seat her and has not reported her out. */
  let asked = false;
  /** The renderer reported her in the chair. */
  let sat = false;
  /** The chair failed during this Focus. */
  let failed = false;
  let readySince: number | null = null;
  let quietSince = 0;
  let releaseGaze: (() => void) | null = null;
  let doze: Doze | null = null;
  let turnSinceDoze = false;

  const holdGaze = (held: boolean): void => {
    if (held) {
      releaseGaze ??= deps.holdGazeDisabled("focus-chair");
      return;
    }
    releaseGaze?.();
    releaseGaze = null;
  };

  const noteDoze = (depth: Doze["depth"] | null, at: number): void => {
    const asleep = doze?.wokeAt === null ? doze : null;
    if (depth) doze = { since: asleep?.since ?? at, wokeAt: null, depth };
    else if (asleep) doze = { ...asleep, wokeAt: at };
  };

  const canSit = (): boolean => !failed && deps.canStartMotion() && !deps.isEntranceRunning();

  const restAt = (at: number, reducedMotion: boolean): ArmchairRest => {
    const quiet = at - quietSince;
    if (reducedMotion || quiet < LIGHT_DOZE_MS) return "watch";
    return quiet < DEEP_DOZE_MS ? "light_doze" : "deep_doze";
  };

  const tick = (): void => {
    const at = now();
    if (!deps.isFocusOn()) {
      failed = false;
      readySince = null;
      // A Focus started while she stands up finds her awake.
      quietSince = at;
      noteDoze(null, at);
      if (asked) {
        holdGaze(false);
        deps.renderer.setArmchair(null);
      }
      return;
    }
    if (!asked) {
      if (!canSit()) {
        readySince = null;
        return;
      }
      readySince ??= at;
      if (at - readySince < SETTLE_MS) return;
      readySince = null;
      asked = true;
      quietSince = at;
    } else if (!sat && !canSit()) {
      readySince = null;
      deps.renderer.setArmchair(null);
      return;
    } else if (!deps.isConversationFree()) {
      quietSince = at;
      turnSinceDoze = true;
    }
    const reducedMotion = deps.reducedMotion();
    const rest = restAt(at, reducedMotion);
    if (rest !== "watch") turnSinceDoze = false;
    holdGaze(rest !== "watch");
    noteDoze(!sat || rest === "watch" ? null : rest === "light_doze" ? "light" : "deep", at);
    deps.renderer.setArmchair({ rest, reducedMotion, turnSinceDoze });
  };

  /** A press on her or a line of hers. */
  const restartQuiet = (): void => {
    quietSince = now();
  };

  const offArmchair = deps.renderer.onArmchair((event) => {
    if (event === "sat") {
      sat = true;
      quietSince = now();
      deps.pushSit();
      return;
    }
    if (sat) deps.pushLeave();
    sat = false;
    asked = false;
    doze = null;
    failed = event === "failed";
    holdGaze(false);
  });
  const offLineStart = deps.onLineStart(restartQuiet);
  deps.stage.addEventListener("pointerdown", restartQuiet, true);
  const timer = setInterval(tick, TICK_MS);

  return {
    doze: () => doze,
    dozeDepth: () =>
      doze && (doze.wokeAt === null || now() - doze.wokeAt < JUST_WOKE_MS) ? doze.depth : null,
    onAwake: () => () => {},
    dispose() {
      clearInterval(timer);
      deps.stage.removeEventListener("pointerdown", restartQuiet, true);
      offLineStart();
      offArmchair();
      holdGaze(false);
    },
  };
}
