/** ask-performance — her side of a first card: the filler pauses, she points to her Ask window as it opens and says one ask line; once no card takes an answer she lets go and the filler resumes. */

import type { FillerPool } from "../../config/validators/filler";
import type { AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { FillerLoop } from "../../io/voice/filler/filler-loop";
import type { SpeechPlayback } from "../../io/voice/tts/speech-playback";
import type { AskWindowController } from "../../io/window/openers/ask-window";
import type { Renderer } from "../../renderer";

export interface AskPerformanceDeps {
  window: Pick<AskWindowController, "send" | "close" | "isOpen" | "side" | "resolveSide">;
  /** Her name, the window's label. */
  name(): string;
  renderer: Pick<Renderer, "playMotion" | "setMotionMirror" | "releaseKeptMotion">;
  filler: Pick<FillerLoop, "pause" | "resume">;
  /** Gives the body back to the thinking loop while her turn is still thinking. */
  resumeThinking(): void;
  speech: Pick<SpeechPlayback, "speakAsideAndWait">;
  lines(): Pick<FillerPool, "ask_allow" | "ask_choose">;
  /** Leans her speech bubble's tail toward the side of her the window sits on. */
  leanTail(side: "left" | "right"): void;
  /** Whether the user is dragging her window. */
  isDragging(): boolean;
  /** Subscribes to the drop that ends a drag. */
  onDragEnd(cb: () => void): () => void;
  isPerched(): boolean;
  isPeeking(): boolean;
}

export interface AskPerformance {
  /** The open cards, oldest first, after every change. */
  cardsChanged(frames: AskSlotFrame[]): void;
  dispose(): void;
}

export function createAskPerformance(_deps: AskPerformanceDeps): AskPerformance {
  return {
    cardsChanged() {},
    dispose() {},
  };
}
