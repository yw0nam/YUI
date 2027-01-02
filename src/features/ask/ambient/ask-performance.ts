/** ask-performance — her side of a card that takes an answer, once none did: the filler pauses, she points to her Ask window as it opens and says one ask line once it shows; once no card takes an answer she lets go and the filler resumes. A card that arrives while her speech is owed holds that speech at the sentence boundary first, and the resume line brings her back to the interrupted line. */

import type { FillerPool } from "../../../config/validators/filler";
import type { DropSettle } from "../../../dispatcher/sources/gesture/window-drop/window-drop-source";
import {
  type AskWindowFrame,
  askFrameKey,
  takesAnswer,
} from "../../../io/chat/tools/run/settings-request-frame";
import type { FillerLoop } from "../../../io/voice/filler/filler-loop";
import { createShuffleBag, type ShuffleBag } from "../../../io/voice/filler/shuffle-bag";
import type { SpeechBreakOff, SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import type { Renderer } from "../../../renderer";
import type { AskWindowController } from "../io/window/ask-window";
import { askSpokenText } from "./ask-spoken-text";

/** The spec's open delay after the cue, owner-picked from the mock as her hand reaches the point; not a measured clip time. */
const POINT_MS = 1100;

/** The line pool a card kind draws from, and the one a break-off draws from. */
const TIERS = {
  allow: { plain: "ask_allow", breaking: "ask_allow_interject" },
  choose: { plain: "ask_choose", breaking: "ask_choose_interject" },
} as const;
type Tier = "ask_allow" | "ask_choose" | "ask_allow_interject" | "ask_choose_interject" | "resume";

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
  /** Standing on her feet (CharacterAvailability.isStanding). */
  isStanding(): boolean;
  /** An ambient stroll is under way; a percher's or climber's directed walk is not one. */
  isStrolling(): boolean;
  /** Whether her body is free, her speech aside (CharacterAvailability.isInTurnBodyFree). */
  isInTurnBodyFree(): boolean;
  /** Whether she may point and speak now, her speech clear (CharacterAvailability.isInTurnReactionFree). */
  isInTurnReactionFree(): boolean;
  /** Whether she still owes speech, which a break-off holds. */
  hasOutstandingSpeech(): boolean;
  /** Whether an utterance is open between its first delta and its end. */
  hasOpenUtterance?(): boolean;
}

export interface AskPerformance {
  /** The open cards, oldest first, after every change. */
  cardsChanged(frames: AskWindowFrame[]): void;
  /** The user hid the Ask window (나중에). */
  windowHidden(): void;
  /** The page reports the card it shows and the send revision it shows it for. */
  cardShown(key: string, revision: number): void;
  /** Reopens the Ask window from the failed-open chip. */
  retryOpen(): void;
  dispose(): void;
}

export function createAskPerformance(deps: AskPerformanceDeps): AskPerformance {
  const bags: Record<Tier, ShuffleBag> = {
    ask_allow: createShuffleBag(),
    ask_choose: createShuffleBag(),
    ask_allow_interject: createShuffleBag(),
    ask_choose_interject: createShuffleBag(),
    resume: createShuffleBag(),
  };
  let frames: AskWindowFrame[] = [];
  /** From an answerable card until none is left: the filler stays paused. */
  let performing = false;
  let shown = false;
  let pendingSpeech = false;
  /** The revision of the last frames sent; only a page confirmation of this revision speaks. */
  let sentRevision = 0;
  /** The card key the page confirmed it shows, and the revision that confirmation answers. */
  let confirmed: { key: string; revision: number } | null = null;
  /** The guide plays and keeps its last frame. */
  let pointing = false;
  /** From begin() until the filler resumes, which a hidden window does before the cards empty. */
  let fillerPaused = false;
  /** The break-off holding her speech, until it is released or cut. */
  let breakOff: SpeechBreakOff | null = null;
  /** Counts performances, so a side resolved for one that has ended is dropped. */
  let run = 0;
  let opening = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let offDrop: (() => void) | undefined;
  let disposed = false;

  function send(focusKey?: string): void {
    const revision = ++sentRevision;
    deps.window.send({
      frames,
      name: deps.name(),
      revision,
      ...(focusKey === undefined ? {} : { focusKey }),
    });
  }

  /** Stops a staging that may not run now; `sendWindow` opens it with no point when no caller is opening it. */
  function bailOutForBusy(sendWindow: boolean): void {
    opening = false;
    pendingSpeech = false;
    endBreakOff();
    if (sendWindow && !deps.window.isOpen()) send();
  }

  function drawLine(tier: Tier): string | undefined {
    return bags[tier].draw(deps.lines()[tier]);
  }

  /** A live break-off holds her speech already, so only her body has to be free; otherwise her speech must be clear too. */
  function readyNow(): boolean {
    return breakOff !== null
      ? deps.isInTurnBodyFree()
      : deps.isInTurnReactionFree() && !(deps.hasOpenUtterance?.() ?? false);
  }

  function sayWhenShown(): void {
    if (!shown || !pendingSpeech || confirmed === null || confirmed.revision !== sentRevision)
      return;
    if (!readyNow()) {
      bailOutForBusy(false);
      return;
    }
    const card = frames.find((frame) => askFrameKey(frame) === confirmed?.key);
    if (!card || !takesAnswer(card)) return;
    const live = breakOff;
    pendingSpeech = false;
    const resolved = askSpokenText(card);
    if (resolved.kind === "silent") return;
    if (resolved.kind === "words") {
      if (live) void live.say(resolved.text);
      else deps.speech.speakAside(resolved.text);
      return;
    }
    const tier = TIERS[card.type !== "ask" ? "allow" : "choose"][live ? "breaking" : "plain"];
    const line = drawLine(tier);
    if (line === undefined) return;
    if (live) void live.say(line, tier);
    else deps.speech.speakAside(line, tier);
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
    else {
      cancelOpen();
      pendingSpeech = false;
      // A window that goes without showing its line ends the hold, and her queue plays on.
      endBreakOff();
    }
  });

  /** `rested` is where a drop comes to rest; without one she stays where she is. */
  async function perform(token: number, rested?: DropSettle): Promise<void> {
    const card = frames.find(takesAnswer);
    if (!card) return;
    if (!readyNow()) {
      bailOutForBusy(true);
      return;
    }
    const focusKey = askFrameKey(card);
    const side = await deps.window.resolveSide().catch(() => deps.window.side());
    if (token !== run) return;
    if (!readyNow()) {
      bailOutForBusy(true);
      return;
    }
    pendingSpeech = true;
    const noPoint = rested ? rested !== "floor" : !(deps.isStrolling() || deps.isStanding());
    if (noPoint) {
      opening = false;
      send(focusKey);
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
      send(focusKey);
      sayWhenShown();
      return;
    }
    openTimer = setTimeout(() => {
      cancelOpen();
      const current = frames.find(takesAnswer);
      send(current ? askFrameKey(current) : focusKey);
    }, POINT_MS);
    deps.window.prepare();
  }

  /** Waits for a drop to settle, then stages the point. */
  function stage(token: number): void {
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

  /** Holds her speech at the next sentence boundary; the staging starts once it holds. */
  function hold(token: number): void {
    const handle = deps.speech.breakOff();
    breakOff = handle;
    void handle.cut.then(() => {
      if (breakOff === handle) breakOff = null;
    });
    void handle.held.then((result) => {
      if (token !== run) return;
      if (result === "cut") bailOutForBusy(true);
      else stage(token);
    });
  }

  /** Ends the live break-off: with a line said and speech queued she says the resume line first. */
  function endBreakOff(): void {
    const live = breakOff;
    breakOff = null;
    live?.release(() => drawLine("resume"));
  }

  function endPoint(): void {
    if (!pointing) return;
    pointing = false;
    // The held guide outranks thinking, so it goes before thinking takes the body back.
    deps.renderer.releaseKeptMotion();
    deps.resumeThinking();
  }

  function resumeFiller(): void {
    if (!fillerPaused) return;
    fillerPaused = false;
    deps.filler.resume();
  }

  function stopWaiting(): void {
    run++;
    cancelOpen();
    pendingSpeech = false;
    offDrop?.();
    offDrop = undefined;
  }

  function begin(): void {
    performing = true;
    opening = true;
    const token = ++run;
    fillerPaused = true;
    deps.filler.pause();
    // Speech still owed is what a break-off is for, so only her body has to be free here.
    if (!deps.isInTurnBodyFree()) {
      bailOutForBusy(false);
      return;
    }
    if (deps.hasOutstandingSpeech() || (deps.hasOpenUtterance?.() ?? false)) {
      hold(token);
      return;
    }
    stage(token);
  }

  function release(): void {
    stopWaiting();
    performing = false;
    endBreakOff();
    endPoint();
    resumeFiller();
  }

  return {
    cardsChanged(next) {
      if (disposed) return;
      frames = next;
      const waiting = next.some(takesAnswer);
      if (performing && !waiting) release();
      if (next.length === 0) {
        confirmed = null;
        deps.window.close();
        return;
      }
      if (waiting && !performing) begin();
      // A prepared window holds back its cards until the point.
      if (openTimer === undefined && (deps.window.isOpen() || (waiting && !opening))) send();
    },
    windowHidden() {
      endBreakOff();
      endPoint();
      resumeFiller();
    },
    cardShown(key, revision) {
      if (disposed) return;
      confirmed = { key, revision };
      sayWhenShown();
    },
    retryOpen() {
      if (disposed) return;
      const first = frames.find(takesAnswer);
      if (!first) return;
      confirmed = null;
      if (!readyNow()) {
        bailOutForBusy(true);
        return;
      }
      if (!performing) {
        performing = true;
        fillerPaused = true;
        deps.filler.pause();
      }
      pendingSpeech = true;
      send(askFrameKey(first));
    },
    dispose() {
      disposed = true;
      confirmed = null;
      stopWaiting();
      endBreakOff();
      offShown();
    },
  };
}
