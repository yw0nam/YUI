/** The pet window's side of its Ask window: the queue's frames open, feed and close it, and its ops reach the queue and the window. */

import type { AskBridge } from "../../io/bridge/ask/ask-bridge";
import type { AskSlotAnswer } from "../../io/chat/tools/run/settings-request-frame";
import type { AskWindowController } from "../../io/window/openers/ask-window";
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
  surfaces: Pick<Surfaces, "setAsks">;
  bridge: Pick<AskBridge, "onOp">;
  window: Pick<AskWindowController, "send" | "hide" | "close" | "resize">;
  name: () => string;
}): AskQueue {
  let answer: (answer: AskSlotAnswer) => boolean = () => false;
  const queue = createAskQueue({
    surfaces: {
      setAsks(frames) {
        surfaces.setAsks(frames);
        if (frames.length) window.send({ frames, name: name() });
        else window.close();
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
      queue.dispose();
    },
  };
}
