/** ask-performance — her side of a card that takes an answer, once none did: the filler pauses, she points to her Ask window as it opens and says one ask line; once no card takes an answer she lets go and the filler resumes. */

import type { FillerPool } from "../../config/validators/filler";
import type { DropSettle } from "../../dispatcher/sources/gesture/window-drop/window-drop-source";
import type { AskWindowFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { FillerLoop } from "../../io/voice/filler/filler-loop";
import { createShuffleBag } from "../../io/voice/filler/shuffle-bag";
import type { SpeechPlayback } from "../../io/voice/tts/speech-playback";
import type { AskWindowController } from "../../io/window/openers/ask-window";
import type { Renderer } from "../../renderer";

/** The spec's open delay after the cue, owner-picked from the mock as her hand reaches the point; not a measured clip time. */
const POINT_MS = 1100;

export interface AskPerformanceDeps {
  window: Pick<
    AskWindowController,
    "send" | "close" | "isOpen" | "side" | "resolveSide" | "onShown"
  >;
  /** Her name, the window's label. */
  name(): string;
  renderer: Pick<Renderer, "playMotion" | "setMotionMirror" | "releaseKeptMotion">;
  filler: Pick<FillerLoop, "pause" | "resume">;
  /** Gives the body back to the thinking loop while her turn is still thinking. */
  resumeThinking(): void;
  /** Speaks her line; the kept guide holds the body through it. */
  speech: Pick<SpeechPlayback, "speakAside">;
  lines(): Pick<FillerPool, "ask_allow" | "ask_choose">;
  /** Leans her speech bubble's tail toward the side of her the window sits on, or back right. */
  leanTail(side: "left" | "right"): void;
  /** True from the user's drag of her window until its drop settles. */
  isDropUnsettled(): boolean;
  /** Subscribes to where each drop settles. */
  onDropSettled(cb: (outcome: DropSettle) => void): () => void;
  isPerched(): boolean;
  isPeeking(): boolean;
}

export interface AskPerformance {
  /** The open cards, oldest first, after every change. */
  cardsChanged(frames: AskWindowFrame[]): void;
  dispose(): void;
}

/** A card still waiting for the user's answer; a Plugin request past its answer takes none. */
const answerable = (frame: AskWindowFrame): boolean =>
  !(frame.type === "plugin_request" && frame.phase !== undefined);

export function createAskPerformance(deps: AskPerformanceDeps): AskPerformance {
  const allowBag = createShuffleBag();
  const chooseBag = createShuffleBag();
  let frames: AskWindowFrame[] = [];
  /** From an answerable card until none is left: the filler stays paused. */
  let performing = false;
  /** From the performance's start until the window is sent its cards. */
  let opening = false;
  /** The guide plays and keeps its last frame. */
  let pointing = false;
  /** Counts performances, so a side resolved for one that has ended is dropped. */
  let run = 0;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let offDrop: (() => void) | undefined;
  let disposed = false;

  function send(): void {
    deps.window.send({ frames, name: deps.name() });
  }

  // Her bubble's tail leans toward the window while it shows its cards.
  const offShown = deps.window.onShown((shown) =>
    deps.leanTail(shown ? deps.window.side() : "right"),
  );

  function openAndSay(allow: boolean): void {
    opening = false;
    // A window already showing has every change of the cards by now.
    if (!deps.window.isOpen()) send();
    const pool = deps.lines();
    const line = allow ? allowBag.draw(pool.ask_allow) : chooseBag.draw(pool.ask_choose);
    if (line !== undefined) deps.speech.speakAside(line);
  }

  /** `rested` is where a drop comes to rest; without one she stays where she is. */
  async function perform(token: number, rested?: DropSettle): Promise<void> {
    const card = frames.find(answerable);
    if (!card) return;
    const allow = card.type !== "ask";
    const side = await deps.window.resolveSide().catch(() => deps.window.side());
    if (token !== run) return;
    const seated = rested ? rested !== "floor" : deps.isPerched() || deps.isPeeking();
    if (!allow || seated) {
      openAndSay(allow);
      return;
    }
    // The unmirrored guide points to screen right; its clip reads the mirror as it starts, so the mirror covers it alone.
    deps.renderer.setMotionMirror(side === "left");
    deps.renderer.playMotion({ id: "guide", keep: true });
    deps.renderer.setMotionMirror(false);
    pointing = true;
    // A window already showing takes the cards at once.
    if (deps.window.isOpen()) openAndSay(allow);
    else openTimer = setTimeout(() => openAndSay(allow), POINT_MS);
  }

  function stopWaiting(): void {
    run++;
    clearTimeout(openTimer);
    offDrop?.();
    offDrop = undefined;
  }

  function begin(): void {
    performing = true;
    opening = true;
    const token = ++run;
    deps.filler.pause();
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
    opening = false;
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
      // A window already showing takes every change at once; a closed one waits for the performance's open.
      if (deps.window.isOpen() || (waiting && !opening)) send();
    },
    dispose() {
      disposed = true;
      stopWaiting();
      offShown();
    },
  };
}
