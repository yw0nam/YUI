/** ask-performance — her side of a card that takes an answer, once none did: the filler pauses, she points to her Ask window as it opens and says one ask line once it shows; once no card takes an answer she lets go and the filler resumes. */

import type { FillerPool } from "../../../config/validators/filler";
import type { Posture } from "../../../contract";
import type { DropSettle } from "../../../dispatcher/sources/gesture/window-drop/window-drop-source";
import type { AskWindowFrame } from "../../../io/chat/tools/run/settings-request-frame";
import type { FillerLoop } from "../../../io/voice/filler/filler-loop";
import { createShuffleBag } from "../../../io/voice/filler/shuffle-bag";
import type { SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import type { Renderer } from "../../../renderer";
import type { AskWindowController } from "../io/window/ask-window";

/** The spec's open delay after the cue, owner-picked from the mock as her hand reaches the point; not a measured clip time. */
const POINT_MS = 1100;

export interface AskPerformanceDeps {
  window: Pick<
    AskWindowController,
    "prepare" | "send" | "close" | "isOpen" | "side" | "resolveSide" | "onShown"
  >;
  /** Her name, the window's label. */
  name(): string;
  renderer: Pick<Renderer, "playMotion" | "releaseKeptMotion">;
  /** Ends an ambient stroll at once, its own turn back to the camera included. */
  cancelStroll(): void;
  filler: Pick<FillerLoop, "pause" | "resume">;
  /** Gives the body back to the thinking loop while her turn is still thinking. */
  resumeThinking(): void;
  /** Speaks her line; the kept guide holds the body through it. */
  speech: Pick<SpeechPlayback, "speakAside" | "breakOff">;
  lines(): Pick<
    FillerPool,
    "ask_allow" | "ask_choose" | "ask_allow_interject" | "ask_choose_interject" | "resume"
  >;
  /** Leans her speech bubble's tail toward the side of her the window sits on, or back right. */
  leanTail(side: "left" | "right"): void;
  /** True from the user's drag of her window until its drop settles. */
  isDropUnsettled(): boolean;
  /** Subscribes to where each drop settles. */
  onDropSettled(cb: (outcome: DropSettle) => void): () => void;
  isPerched(): boolean;
  isPeeking(): boolean;
  /** Her posture as the dispatcher last set it. */
  posture(): Posture["state"];
  /** An ambient stroll is under way; a percher's or climber's directed walk is not one. */
  isStrolling(): boolean;
  /** Whether she may point and speak now (CharacterAvailability.isInTurnReactionFree). */
  isInTurnReactionFree(): boolean;
  /** Whether her body is free, her speech aside (CharacterAvailability.isInTurnBodyFree). */
  isInTurnBodyFree(): boolean;
  /** Whether her speech is still owed. */
  hasOutstandingSpeech(): boolean;
}

export interface AskPerformance {
  /** The open cards, oldest first, after every change. */
  cardsChanged(frames: AskWindowFrame[]): void;
  /** The user hid the Ask window (나중에). */
  windowHidden(): void;
  dispose(): void;
}

/** A card still waiting for the user's answer; a request past its answer takes none. */
const answerable = (frame: AskWindowFrame): boolean =>
  !(
    (frame.type === "plugin_request" || frame.type === "local_access_request") &&
    frame.phase !== undefined
  );

export function createAskPerformance(deps: AskPerformanceDeps): AskPerformance {
  const allowBag = createShuffleBag();
  const chooseBag = createShuffleBag();
  let frames: AskWindowFrame[] = [];
  /** From an answerable card until none is left: the filler stays paused. */
  let performing = false;
  let shown = false;
  let pendingLine: "allow" | "choose" | undefined;
  /** The guide plays and keeps its last frame. */
  let pointing = false;
  /** Counts performances, so a side resolved for one that has ended is dropped. */
  let run = 0;
  let opening = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let offDrop: (() => void) | undefined;
  let disposed = false;

  function send(): void {
    deps.window.send({ frames, name: deps.name() });
  }

  /** Stops a staging that may not run now; `sendWindow` opens it with no point when no caller is opening it. */
  function bailOutForBusy(sendWindow: boolean): void {
    opening = false;
    pendingLine = undefined;
    if (sendWindow && !deps.window.isOpen()) send();
  }

  function sayWhenShown(): void {
    if (!shown || !pendingLine) return;
    if (!deps.isInTurnReactionFree()) {
      bailOutForBusy(false);
      return;
    }
    const pool = deps.lines();
    const line =
      pendingLine === "allow" ? allowBag.draw(pool.ask_allow) : chooseBag.draw(pool.ask_choose);
    pendingLine = undefined;
    if (line !== undefined) deps.speech.speakAside(line);
  }

  function cancelOpen(): void {
    opening = false;
    clearTimeout(openTimer);
    openTimer = undefined;
  }

  const offShown = deps.window.onShown((on) => {
    shown = on;
    deps.leanTail(on ? deps.window.side() : "right");
    if (on) sayWhenShown();
    else cancelOpen();
  });

  /** `rested` is where a drop comes to rest; without one she stays where she is. */
  async function perform(token: number, rested?: DropSettle): Promise<void> {
    const card = frames.find(answerable);
    if (!card) return;
    if (!deps.isInTurnReactionFree()) {
      bailOutForBusy(true);
      return;
    }
    const allow = card.type !== "ask";
    const side = await deps.window.resolveSide().catch(() => deps.window.side());
    if (token !== run) return;
    if (!deps.isInTurnReactionFree()) {
      bailOutForBusy(true);
      return;
    }
    const noPoint = rested
      ? rested !== "floor"
      : !(
          deps.isStrolling() ||
          (deps.posture() === "standing" && !deps.isPerched() && !deps.isPeeking())
        );
    pendingLine = allow ? "allow" : "choose";
    if (!allow || noPoint) {
      opening = false;
      if (!deps.window.isOpen()) send();
      sayWhenShown();
      return;
    }
    // The stroll stops before she points.
    deps.cancelStroll();
    // The unmirrored guide points to screen left; mirror it per signal when the window sits to screen right.
    deps.renderer.playMotion({ id: "guide", keep: true, mirror: side === "right" });
    pointing = true;
    if (deps.window.isOpen()) {
      opening = false;
      sayWhenShown();
      return;
    }
    openTimer = setTimeout(() => {
      cancelOpen();
      send();
    }, POINT_MS);
    deps.window.prepare();
  }

  function stopWaiting(): void {
    run++;
    cancelOpen();
    pendingLine = undefined;
    offDrop?.();
    offDrop = undefined;
  }

  function begin(): void {
    performing = true;
    opening = true;
    const token = ++run;
    deps.filler.pause();
    if (!deps.isInTurnReactionFree()) {
      bailOutForBusy(false);
      return;
    }
    if (!deps.isDropUnsettled()) {
      void perform(token);
      return;
    }
    // The perch and peek reads lag the drop, so where it rested decides.
    offDrop = deps.onDropSettled((rested) => {
      offDrop?.();
      offDrop = undefined;
      void perform(token, rested);
    });
  }

  function release(): void {
    stopWaiting();
    performing = false;
    if (pointing) {
      pointing = false;
      // The held guide outranks thinking, so it goes before thinking takes the body back.
      deps.renderer.releaseKeptMotion();
      deps.resumeThinking();
    }
    deps.filler.resume();
  }

  return {
    cardsChanged(next) {
      if (disposed) return;
      frames = next;
      const waiting = next.some(answerable);
      if (performing && !waiting) release();
      if (next.length === 0) {
        deps.window.close();
        return;
      }
      if (waiting && !performing) begin();
      // A prepared window holds back its cards until the point.
      if (openTimer === undefined && (deps.window.isOpen() || (waiting && !opening))) send();
    },
    windowHidden() {},
    dispose() {
      disposed = true;
      stopWaiting();
      offShown();
    },
  };
}
