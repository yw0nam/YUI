/** The Ask window's page linked to its owner pet window. */

import type { AskBridge } from "../../io/bridge/ask/ask-bridge";
import type { AskWindowView } from "../../ui/ask-window/ask-window-view";

export function linkAskPage(_: {
  bridge: Pick<AskBridge, "onFrames" | "emitOp">;
  view: Pick<AskWindowView, "set" | "onAnswer" | "onLater" | "onDismiss">;
}): () => void {
  return () => {};
}
