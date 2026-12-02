/** The pet window's side of its Ask window. */

import type { AskBridge } from "../../io/bridge/ask/ask-bridge";
import type { AskWindowController } from "../../io/window/openers/ask-window";
import type { Surfaces } from "../../ui/surfaces/surfaces";
import { type AskQueue, createAskQueue } from "../turn/ask-queue";

export function wireAskWindow(_: {
  surfaces: Pick<Surfaces, "setAsks">;
  bridge: Pick<AskBridge, "onOp">;
  window: Pick<AskWindowController, "send" | "hide" | "close" | "resize">;
  name: () => string;
}): AskQueue {
  return createAskQueue({ surfaces: { setAsks() {}, onAskAnswer() {} } });
}
