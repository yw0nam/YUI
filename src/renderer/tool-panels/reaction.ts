/** Puzzled reaction — the reaction marks and her face, staged from the clip she plays at the tool panels. */

import type { FaceLease } from "../expression/face-leases";
import type { MarkKind, ToolPanelMarksPort } from "../reaction-marks/reaction-marks";
import { crossedFrame } from "./easing";
import {
  CLIP_FPS,
  PUZZLED_FACE_FRAME,
  PUZZLED_FRAMES,
  PUZZLED_QUESTION_WINDOWS,
  type Puzzle,
  SOLVED_BULB_FROM,
  SOLVED_BULB_HIDE,
  SOLVED_FACE_FRAME,
  SOLVED_FRAMES,
  type ToolClipId,
} from "./presentation";
import type { ToolPanelsDeps } from "./tool-panels";

/** Her loop face's transition, short enough to read as a change of attention. */
const FACE_TRANSITION_MS = 250;
/** A face cut mid-show reveals the face beneath quickly. */
const CUT_REVEAL_MS = 250;
/** The satisfied face holds this long before giving way to the rest at the standard reveal. */
const HAPPY_HOLD_S = 1.5;
/** The bulb shows this long under reduced motion, 30 frames at 30 fps. */
const REDUCED_BULB_S = 1;

export interface ToolReactionInput {
  clip: ToolClipId | null;
  frame: number | null;
  dt: number;
  reducedMotion: boolean;
  puzzle: Puzzle;
  holding: boolean;
}

export interface ToolReaction {
  step(input: ToolReactionInput): void;
  cut(): void;
  isAnimating(): boolean;
}

/** True when `current` passed `target` since `previous`; on an entry's first sample, after it. */
function crossed(
  previous: number | null,
  current: number,
  target: number,
  period: number,
): boolean {
  if (previous === null) return current >= target;
  return crossedFrame(previous, current, target, period);
}

export function createToolReaction(deps: {
  marks: Pick<ToolPanelMarksPort, "hide"> & {
    show(kind: MarkKind, side: "free" | "held"): void;
  };
  expression: ToolPanelsDeps["expression"];
  random: () => number;
}): ToolReaction {
  const { marks, expression, random } = deps;

  let previousClip: ToolClipId | null = null;
  let previousFrame: number | null = null;
  let puzzledFace: FaceLease | null = null;
  let entryFace: "curious" | "thinking" = "curious";
  let faceShown = false;
  let happyFace: FaceLease | null = null;
  let happyHoldS: number | null = null;
  let happyShown = false;
  let reducedPhase: "none" | "puzzled" | "solved" = "none";
  let virtualFrame = 0;
  let bulbElapsedS = 0;

  function revealPuzzled(): void {
    if (!puzzledFace) return;
    puzzledFace.release(CUT_REVEAL_MS);
    puzzledFace = null;
  }

  function revealHappy(): void {
    if (happyFace) {
      happyFace.release(CUT_REVEAL_MS);
      happyFace = null;
    }
    happyHoldS = null;
  }

  /** Picks her loop face and cancels a satisfied hold that a new loop replaces. */
  function enterLoop(): void {
    entryFace = random() < 0.5 ? "curious" : "thinking";
    faceShown = false;
    revealHappy();
  }

  function showPuzzledFaceIfCrossed(frame: number): void {
    if (faceShown) return;
    if (!crossed(previousFrame, frame, PUZZLED_FACE_FRAME, PUZZLED_FRAMES)) return;
    faceShown = true;
    puzzledFace = expression.showIfResting({
      id: entryFace,
      intensity: 1,
      transition_ms: FACE_TRANSITION_MS,
    });
  }

  function showQuestion(frame: number | null): void {
    const window =
      frame === null
        ? undefined
        : PUZZLED_QUESTION_WINDOWS.find((entry) => frame >= entry.from && frame <= entry.to);
    if (window) marks.show("question", window.side);
    else marks.hide();
  }

  function tickHappyHold(dt: number): void {
    if (happyHoldS === null) return;
    happyHoldS -= dt;
    if (happyHoldS > 0) return;
    happyHoldS = null;
    happyFace?.release();
    happyFace = null;
  }

  /** Hides the question mark and gives the loop face back as the solved clip starts. */
  function enterSolved(): void {
    marks.hide();
    revealPuzzled();
    happyShown = false;
  }

  function showHappyIfCrossed(frame: number): void {
    if (happyShown) return;
    if (!crossed(previousFrame, frame, SOLVED_FACE_FRAME, SOLVED_FRAMES)) return;
    happyShown = true;
    happyFace = expression.showIfResting({
      id: "happy",
      intensity: 0.6,
      transition_ms: FACE_TRANSITION_MS,
    });
    if (happyFace) happyHoldS = HAPPY_HOLD_S;
  }

  function markBulb(frame: number): void {
    if (frame >= SOLVED_BULB_FROM && frame < SOLVED_BULB_HIDE) marks.show("bulb", "free");
    else if (frame >= SOLVED_BULB_HIDE) marks.hide();
  }

  function cut(): void {
    marks.hide();
    revealPuzzled();
    revealHappy();
    previousClip = null;
    previousFrame = null;
    faceShown = false;
    happyShown = false;
    reducedPhase = "none";
    virtualFrame = 0;
    bulbElapsedS = 0;
  }

  function stepClips(input: ToolReactionInput): void {
    const { clip, frame, dt, holding } = input;
    if (!holding) {
      cut();
      return;
    }

    const leftLoop =
      previousClip === "tool_puzzled" && clip !== "tool_puzzled" && clip !== "tool_solved";
    const leftSolved =
      previousClip === "tool_solved" && clip !== "tool_solved" && clip !== "tool_tap";
    if (leftLoop || leftSolved) cut();

    if (clip !== previousClip) {
      if (clip === "tool_puzzled") enterLoop();
      else if (clip === "tool_solved") enterSolved();
      previousFrame = null;
      previousClip = clip;
    }

    if (clip === "tool_puzzled" && frame !== null) {
      showPuzzledFaceIfCrossed(frame);
      showQuestion(frame);
    } else if (clip === "tool_solved" && frame !== null) {
      markBulb(frame);
      showHappyIfCrossed(frame);
    }

    tickHappyHold(dt);
    previousFrame = frame;
  }

  function stepReduced(input: ToolReactionInput): void {
    const { dt, puzzle, holding } = input;
    if (!holding || puzzle === "none") {
      cut();
      return;
    }

    if (puzzle === "puzzled") {
      if (reducedPhase !== "puzzled") {
        enterLoop();
        reducedPhase = "puzzled";
        virtualFrame = 0;
        puzzledFace = expression.showIfResting({
          id: entryFace,
          intensity: 1,
          transition_ms: FACE_TRANSITION_MS,
        });
      }
      virtualFrame = (virtualFrame + dt * CLIP_FPS) % PUZZLED_FRAMES;
      showQuestion(virtualFrame);
      return;
    }

    // puzzle === "solved"
    if (reducedPhase !== "solved") {
      if (reducedPhase === "puzzled") revealPuzzled();
      reducedPhase = "solved";
      bulbElapsedS = 0;
      marks.show("bulb", "free");
      happyShown = true;
      happyFace = expression.showIfResting({
        id: "happy",
        intensity: 0.6,
        transition_ms: FACE_TRANSITION_MS,
      });
      happyHoldS = happyFace ? HAPPY_HOLD_S : null;
    }
    bulbElapsedS += dt;
    if (bulbElapsedS >= REDUCED_BULB_S) marks.hide();
    tickHappyHold(dt);
  }

  return {
    step(input) {
      if (input.reducedMotion) {
        stepReduced(input);
        return;
      }
      if (reducedPhase !== "none") cut();
      stepClips(input);
    },

    cut,

    isAnimating() {
      return (
        happyHoldS !== null ||
        reducedPhase === "puzzled" ||
        (reducedPhase === "solved" && bulbElapsedS < REDUCED_BULB_S)
      );
    },
  };
}
