/** The pet window's side of its Ask window: the queue's frames open, feed and close it, and its ops reach the queue and the window. */

import type { AskBridge } from "../../io/bridge/ask/ask-bridge";
import type { AskSlotAnswer, AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { AskWindowController } from "../../io/window/openers/ask-window";
import { type AskChipPhase, createAskChip } from "../../ui/ask-chip/ask-chip";
import type { Surfaces } from "../../ui/surfaces/surfaces";
import { type AskQueue, createAskQueue } from "../turn/ask-queue";

/** The window's Ask queue, shown on her own surfaces and in her Ask window. */
export function wireAskWindow({
  surfaces,
  bridge,
  window,
  name,
}: {
  /** Her surfaces, which show that a card waits. */
  surfaces: Pick<Surfaces, "setAsks" | "askSlot">;
  bridge: Pick<AskBridge, "onOp">;
  window: Pick<
    AskWindowController,
    "send" | "show" | "hide" | "close" | "resize" | "isOpen" | "side" | "onShown"
  >;
  name: () => string;
}): AskQueue {
  let answer: (answer: AskSlotAnswer) => boolean = () => false;
  let frames: AskSlotFrame[] = [];
  let later = false;
  let failed = false;

  const chip = createAskChip({ mount: surfaces.askSlot, onOpen: open });

  function phase(): AskChipPhase {
    return failed ? "failed" : later ? "later" : "shown";
  }

  function render(): void {
    chip.update({ frames, phase: phase(), side: window.side() });
  }

  function open(): void {
    if (frames.length === 0) return;
    if (failed) {
      // A failed open left no window to show, so the card opens a new one.
      failed = false;
      window.send({ frames, name: name() });
    } else if (later) {
      later = false;
      window.show();
    }
    render();
  }

  const offShown = window.onShown((shown) => {
    // Hidden by 나중에 keeps its window; a failed or closed open has none.
    later = !shown && frames.length > 0 && window.isOpen();
    failed = !shown && frames.length > 0 && !window.isOpen();
    render();
  });

  const queue = createAskQueue({
    surfaces: {
      setAsks(next) {
        frames = next;
        surfaces.setAsks(next);
        if (next.length === 0) {
          later = false;
          failed = false;
          window.close();
        } else {
          if (!window.isOpen()) failed = false;
          window.send({ frames: next, name: name() });
        }
        render();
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
        break;
      case "height":
        window.resize(op.px);
        break;
      case "ready":
        break;
    }
  });
  return {
    ...queue,
    dispose() {
      off();
      // The empty publish hides the chip before it goes.
      queue.dispose();
      offShown();
      chip.dispose();
    },
  };
}
