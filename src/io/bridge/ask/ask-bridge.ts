/**
 * The pet window ↔ its Ask window. The pet window sends the open cards to its own Ask window's
 * label; the Ask window sends what the user did to its owner's label alone, since a decision may
 * hold secret values.
 */

import type { AskSlotAnswer, AskSlotFrame } from "../../chat/tools/run/settings-request-frame";
import { type BridgeTransport, createBridgeCore, type WindowKind } from "../core/bridge-core";

// A global `listen` would also receive every `emitTo`, so only `listenOwn` listens on these.
const CH_FRAMES = "yui://ask-frames";
const CH_ENTER = "yui://ask-enter";
const CH_OP = "yui://ask-op";

/** Pet → its Ask window: the open frames, oldest first, and her name. */
export interface AskFrames {
  frames: AskSlotFrame[];
  name: string;
}

/** Ask window → its owner pet window: an answer, 나중에, a failed card's 닫기, its content height, or its boot. */
export type AskOp =
  | { op: "answer"; answer: AskSlotAnswer }
  | { op: "later" }
  | { op: "dismiss"; id: string }
  | { op: "height"; px: number }
  | { op: "ready" };

export interface AskBridge {
  /** Pet → the Ask window labelled `target`. */
  emitFrames(target: string, frames: AskFrames): void;
  onFrames(cb: (frames: AskFrames) => void): () => void;
  /** Pet → its Ask window, once the window shows sized: play the entrance, the window sitting on her `side`. */
  emitEnter(target: string, side: "left" | "right"): void;
  onEnter(cb: (side: "left" | "right") => void): () => void;
  /** Ask window → its owner only. */
  emitOp(op: AskOp): void;
  /** Hears the ops of this window's own Ask window, each of a known shape. */
  onOp(cb: (op: AskOp) => void): () => void;
  /** Settles once every listener registered so far is in place. */
  listening(): Promise<void>;
  dispose(): void;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** An answer names its Ask or its request; its owner checks the rest. */
const isAnswer = (v: unknown): v is AskSlotAnswer =>
  isObject(v) &&
  (typeof v.ask_id === "string" ||
    ((v.type === "settings_request" || v.type === "plugin_request") &&
      typeof v.request_id === "string"));

function wellFormed(op: Partial<AskOp> & Record<string, unknown>): op is AskOp {
  switch (op.op) {
    case "answer":
      return isAnswer(op.answer);
    case "dismiss":
      return typeof op.id === "string";
    case "height":
      return typeof op.px === "number";
    case "later":
    case "ready":
      return true;
    default:
      return false;
  }
}

export function createAskBridge(
  transport: BridgeTransport | undefined,
  /** `owner` labels the pet window an Ask window's ops go to. */
  opts: { windowKind: WindowKind; owner?: string },
): AskBridge {
  const core = createBridgeCore(transport, opts.windowKind);
  return {
    emitFrames(target, frames) {
      core.emitTo(target, CH_FRAMES, frames);
    },
    onFrames(cb) {
      return core.on<AskFrames>(
        CH_FRAMES,
        (payload) => {
          if (isObject(payload) && Array.isArray(payload.frames)) cb(payload);
        },
        { own: true },
      );
    },
    emitEnter(target, side) {
      core.emitTo(target, CH_ENTER, { side });
    },
    onEnter(cb) {
      return core.on<unknown>(
        CH_ENTER,
        (payload) => {
          if (isObject(payload) && (payload.side === "left" || payload.side === "right"))
            cb(payload.side);
        },
        { own: true },
      );
    },
    emitOp(op) {
      if (opts.owner !== undefined) core.emitTo(opts.owner, CH_OP, op);
    },
    onOp(cb) {
      return core.on<unknown>(
        CH_OP,
        (op) => {
          if (isObject(op) && wellFormed(op)) cb(op);
        },
        { scoped: true, own: true },
      );
    },
    listening: core.listening,
    dispose: core.dispose,
  };
}
