/** The Focus chair rule: when a Focus seats her in the armchair, and when she dozes, wakes and stands. */

import type { ArmchairPresentation, ArmchairRest, Renderer } from "../../../renderer";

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
  /** The face she wakes with from each doze; null: none. */
  wakeFaces(): ArmchairPresentation["wakeFaces"];
  /** The dispatcher admitted a turn. */
  onTurnAdmitted(listener: () => void): () => void;
  /** The sleep_talk pool has a line. */
  talksInSleep(): boolean;
  /** Says one sleep-talk line as an aside, settling when it ended or was cut. */
  sleepTalk(): Promise<unknown>;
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
}

export interface FocusChair {
  /** Null before her first doze and once she leaves the chair. */
  doze(): Doze | null;
  /** True while a doze event has not been ended by awake, leaving the chair or the Focus ending. */
  isDozing(): boolean;
  /** Calls `listener` when isDozing turns false: the depth on awake, null on the other ways. */
  onAwake(listener: (depth: "light" | "deep" | null) => void): () => void;
  /** Whether the last press on her found her nodding off, dozing or stirring, so it is the press that wakes her. */
  pressWoke(): boolean;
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
/** How long a turn stirs her before she wakes. */
const STIR_MS = 1_200;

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
  let depth: "light" | "deep" | null = null;
  /** The last press found her in a doze, so it is the press that wakes her. */
  let woke = false;
  /** The rest last asked for; a stir holds it until she wakes. */
  let askedRest: ArmchairRest = "watch";
  let stirAt: number | null = null;
  /** Pending sleep-talk lines; the busy conversation they cause does not count. */
  let sleepTalks = 0;
  const awakeListeners = new Set<(depth: "light" | "deep" | null) => void>();

  const holdGaze = (held: boolean): void => {
    if (held) {
      releaseGaze ??= deps.holdGazeDisabled("focus-chair");
      return;
    }
    releaseGaze?.();
    releaseGaze = null;
  };

  const noteDoze = (dozing: boolean, at: number): void => {
    const asleep = doze !== null && doze.wokeAt === null;
    if (dozing === asleep) return;
    if (dozing) doze = { since: at, wokeAt: null };
    else if (doze) doze = { ...doze, wokeAt: at };
  };

  const clearDepth = (notify: "light" | "deep" | null): void => {
    if (depth === null) return;
    depth = null;
    for (const listener of [...awakeListeners]) listener(notify);
  };

  const speakInSleep = (): void => {
    sleepTalks += 1;
    const settle = (): void => {
      sleepTalks -= 1;
    };
    void deps.sleepTalk().then(settle, settle);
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
      noteDoze(false, at);
      askedRest = "watch";
      stirAt = null;
      clearDepth(null);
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
    } else if (stirAt !== null && at >= stirAt) {
      stirAt = null;
      quietSince = at;
      turnSinceDoze = true;
    } else if (!deps.isConversationFree() && sleepTalks === 0 && stirAt === null) {
      quietSince = at;
      turnSinceDoze = true;
    }
    const reducedMotion = deps.reducedMotion();
    const rest = restAt(at, reducedMotion);
    const shownRest = stirAt !== null && !reducedMotion ? askedRest : rest;
    if (shownRest !== "watch") turnSinceDoze = false;
    holdGaze(shownRest !== "watch");
    noteDoze(sat && shownRest !== "watch", at);
    askedRest = shownRest;
    deps.renderer.setArmchair({
      rest: shownRest,
      reducedMotion,
      turnSinceDoze,
      wakeFaces: deps.wakeFaces(),
    });
  };

  /** A press on her drops the stir; a line of hers also counts as a wake by a turn. */
  const onPress = (): void => {
    woke = depth !== null || askedRest !== "watch";
    quietSince = now();
    stirAt = null;
  };
  const onLineStart = (): void => {
    quietSince = now();
    stirAt = null;
    turnSinceDoze = true;
  };

  const offArmchair = deps.renderer.onArmchair((event) => {
    if (event === "sat") {
      sat = true;
      quietSince = now();
      deps.pushSit();
      return;
    }
    if (event === "light_doze" || event === "deep_doze") {
      depth = event === "light_doze" ? "light" : "deep";
      if (doze?.wokeAt === null && deps.isConversationFree()) speakInSleep();
      return;
    }
    if (event === "awake") {
      clearDepth(depth);
      stirAt = null;
      return;
    }
    if (sat) deps.pushLeave();
    sat = false;
    asked = false;
    doze = null;
    askedRest = "watch";
    stirAt = null;
    failed = event === "failed";
    holdGaze(false);
    clearDepth(null);
  });
  const offTurnAdmitted = deps.onTurnAdmitted(() => {
    if (depth === null || restAt(now(), deps.reducedMotion()) === "watch") return;
    if (stirAt === null) stirAt = now() + (deps.talksInSleep() ? STIR_MS : 0);
  });
  const offLineStart = deps.onLineStart(onLineStart);
  deps.stage.addEventListener("pointerdown", onPress, true);
  const timer = setInterval(tick, TICK_MS);

  return {
    doze: () => doze,
    isDozing: () => depth !== null,
    pressWoke: () => woke,
    onAwake(listener) {
      awakeListeners.add(listener);
      return () => {
        awakeListeners.delete(listener);
      };
    },
    dispose() {
      clearInterval(timer);
      deps.stage.removeEventListener("pointerdown", onPress, true);
      offTurnAdmitted();
      offLineStart();
      offArmchair();
      awakeListeners.clear();
      holdGaze(false);
    },
  };
}
