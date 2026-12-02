/** The pet window ↔ its Ask window: the cards it shows, and what the user did on them. */

import type { AskSlotAnswer, AskSlotFrame } from "../../chat/tools/run/settings-request-frame";
import type { BridgeTransport, WindowKind } from "../core/bridge-core";

/** Pet → its Ask window: the open frames, oldest first, and her name. */
export interface AskFrames {
  frames: AskSlotFrame[];
  name: string;
}

/** Ask window → its owner pet window. */
export type AskOp =
  | { op: "answer"; answer: AskSlotAnswer }
  | { op: "later" }
  | { op: "dismiss"; id: string }
  | { op: "height"; px: number }
  | { op: "ready" };

export interface AskBridge {
  emitFrames(target: string, frames: AskFrames): void;
  onFrames(cb: (frames: AskFrames) => void): () => void;
  emitOp(op: AskOp): void;
  onOp(cb: (op: AskOp) => void): () => void;
  dispose(): void;
}

export function createAskBridge(
  _transport: BridgeTransport | undefined,
  _opts: { windowKind: WindowKind; owner?: string },
): AskBridge {
  return {
    emitFrames() {},
    onFrames: () => () => {},
    emitOp() {},
    onOp: () => () => {},
    dispose() {},
  };
}
