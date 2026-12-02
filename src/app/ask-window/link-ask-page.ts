/** The Ask window's page linked to its owner pet window: the frames it sends draw the view, and what the user does goes back to it. */

import type { AskBridge } from "../../io/bridge/ask/ask-bridge";
import type { AskWindowView } from "../../ui/ask-window/ask-window-view";

export function linkAskPage({
  bridge,
  view,
}: {
  bridge: Pick<AskBridge, "onFrames" | "emitOp">;
  view: Pick<AskWindowView, "set" | "onAnswer" | "onLater" | "onDismiss">;
}): () => void {
  // The owner decides; the card takes the send as done.
  view.onAnswer((answer) => {
    bridge.emitOp({ op: "answer", answer });
    return true;
  });
  view.onLater(() => bridge.emitOp({ op: "later" }));
  view.onDismiss((id) => bridge.emitOp({ op: "dismiss", id }));
  return bridge.onFrames(({ frames, name }) => view.set(frames, name));
}
