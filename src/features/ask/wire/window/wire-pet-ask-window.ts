/** The pet window's side of its Ask window: the queue's frames reach her surfaces, the chip and her Ask performance, which opens, feeds and closes the window; the window's ops reach the queue and the window. */

import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import type { Surfaces } from "../../../../ui/surfaces/surfaces";
import type { AskBridge } from "../../io/bridge/ask-bridge";
import type { AskWindowController } from "../../io/window/ask-window";
import { createAskChip } from "../../ui/chip/ask-chip";
import { type AskQueue, createAskQueue } from "../requests/ask-queue";

/** The window's Ask queue, shown on her own surfaces and in her Ask window. */
/** Her Ask performance, told the open cards after every change and the window's hide. */
interface AskPerformancePort {
  cardsChanged(frames: AskWindowFrame[]): void;
  windowHidden(): void;
  cardShown?(key: string, revision: number): void;
  retryOpen?(): void;
}

export function wirePetAskWindow({
  surfaces,
  bridge,
  window,
  name,
}: {
  /** Her surfaces, which show that a card waits. */
  surfaces: Pick<Surfaces, "setAsks" | "askChipSlot">;
  bridge: Pick<AskBridge, "onOp">;
  window: Pick<
    AskWindowController,
    "send" | "show" | "hide" | "resize" | "isOpen" | "side" | "onShown"
  >;
  name: () => string;
}): AskQueue & {
  setPerformance(performance: AskPerformancePort): void;
} {
  // Her Ask performance is wired after the queue, so it attaches once it exists.
  let performance: AskPerformancePort | null = null;
  let answer: (answer: AskWindowAnswer) => boolean = () => false;
  let currentFrames: AskWindowFrame[] = [];
  const chip = createAskChip({
    mount: surfaces.askChipSlot,
    window,
    name,
    onRetry: () => {
      if (performance?.retryOpen) performance.retryOpen();
      else window.send({ frames: currentFrames, name: name() });
    },
  });

  const queue = createAskQueue({
    surfaces: {
      setAsks(next) {
        currentFrames = next;
        surfaces.setAsks(next);
        chip.setFrames(next);
        performance?.cardsChanged(next);
      },
      onAskAnswer(cb) {
        answer = cb;
      },
    },
  });
  const off = bridge.onOp((op) => {
    switch (op.op) {
      case "answer":
        answer(op.answer);
        break;
      case "dismiss":
        queue.dismiss(op.id);
        break;
      case "later":
        window.hide();
        performance?.windowHidden();
        break;
      case "height":
        window.resize(op.px);
        break;
      case "shown":
        performance?.cardShown?.(op.key, op.revision);
        break;
      case "ready":
        break;
    }
  });
  return {
    ...queue,
    setPerformance(next) {
      performance = next;
    },
    dispose() {
      off();
      // The empty publish hides the chip before it goes.
      queue.dispose();
      chip.dispose();
    },
  };
}
