/** The Ask window's page linked to its owner pet window: the frames and the entrance it sends draw the view, and what the user does and the page's height go back to it. */

import type { AskBridge } from "../../io/bridge/ask/ask-bridge";
import type { AskWindowView } from "../../ui/ask-window/ask-window-view";

export function linkAskPage({
  bridge,
  view,
}: {
  bridge: Pick<AskBridge, "onFrames" | "onEnter" | "emitOp">;
  view: Pick<AskWindowView, "set" | "enter" | "onAnswer" | "onLater" | "onDismiss" | "onHeight">;
}): () => void {
  // The owner decides; the card takes the send as done.
  view.onAnswer((answer) => {
    bridge.emitOp({ op: "answer", answer });
    return true;
  });
  view.onLater(() => bridge.emitOp({ op: "later" }));
  view.onDismiss((id) => bridge.emitOp({ op: "dismiss", id }));
  view.onHeight((px) => bridge.emitOp({ op: "height", px }));
  const offFrames = bridge.onFrames(({ frames, name }) => view.set(frames, name));
  const offEnter = bridge.onEnter(view.enter);
  return () => {
    offFrames();
    offEnter();
  };
}
