/**
 * The pet window ↔ its Ask window. The pet window sends the open cards to its own Ask window's
 * label; the Ask window sends what the user did to its owner's label alone, since a decision may
 * hold secret values.
 */

import type { AskAnswer, QuestionAnswer } from "../../../../contract";
import {
  type BridgeTransport,
  createBridgeCore,
  type WindowKind,
} from "../../../../io/bridge/core/bridge-core";
import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";

// A global `listen` would also receive every `emitTo`, so only `listenOwn` listens on these.
const CH_FRAMES = "yui://ask-frames";
const CH_ENTER = "yui://ask-enter";
const CH_OP = "yui://ask-op";

/** Pet → its Ask window: the open frames, oldest first, her name, and the revision and focus the page confirms. */
export interface AskFrames {
  frames: AskWindowFrame[];
  name: string;
  revision?: number;
  focusKey?: string;
}

/** Ask window → its owner pet window: an answer, 나중에, a failed card's 닫기, its content height, its boot, or the page it shows. */
export type AskOp =
  | { op: "answer"; answer: AskWindowAnswer }
  | { op: "later" }
  | { op: "dismiss"; id: string }
  | { op: "height"; px: number }
  | { op: "ready" }
  | { op: "shown"; key: string; revision: number };

export interface AskBridge {
  /** Pet → the Ask window labelled `target`. */
  emitFrames(target: string, frames: AskFrames): void;
  onFrames(cb: (frames: AskFrames) => void): () => void;
  /** Pet → its Ask window, once the window shows sized: play the entrance, the window sitting on her `side`. */
  emitEnter(target: string, side: "left" | "right"): void;
  onEnter(cb: (side: "left" | "right") => void): () => void;
  /** Ask window → its owner only. */
  emitOp(op: AskOp): void;
  /** Hears the ops of this window's own Ask window, each of a known shape; an Ask's Answer keeps only its own fields. */
  onOp(cb: (op: AskOp) => void): () => void;
  /** Settles once every listener registered so far is in place. */
  listening(): Promise<void>;
  dispose(): void;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((item) => typeof item === "string");

/** One question's answer cut to `{ choice?, choices?, text? }`, or null when unreadable. */
function readQuestionAnswer(v: unknown): QuestionAnswer | null {
  if (!isObject(v)) return null;
  const { choice, choices, text } = v;
  if (choice !== undefined && typeof choice !== "string") return null;
  if (choices !== undefined && !isStrings(choices)) return null;
  if (text !== undefined && typeof text !== "string") return null;
  if (choice === undefined && choices === undefined && text === undefined) return null;
  return {
    ...(choice === undefined ? {} : { choice }),
    ...(choices === undefined ? {} : { choices }),
    ...(text === undefined ? {} : { text }),
  };
}

/** An Ask's Answer in its own shape — a non-empty ask_id and non-empty question answers map — or null. */
function readAskAnswer({ ask_id, answers }: Record<string, unknown>): AskAnswer | null {
  if (typeof ask_id !== "string" || ask_id === "") return null;
  if (!isObject(answers)) return null;
  const rawEntries = Object.entries(answers);
  if (rawEntries.length === 0) return null;
  const entries: [string, QuestionAnswer][] = [];
  for (const [qId, raw] of rawEntries) {
    if (qId === "") return null;
    const cleaned = readQuestionAnswer(raw);
    if (!cleaned) return null;
    entries.push([qId, cleaned]);
  }
  return { ask_id, answers: Object.fromEntries(entries) };
}

/** An answer as it may cross: an Ask's Answer cut to its own fields, or a request's decision by its type and id, whose owner checks the rest. */
function readAnswer(v: unknown): AskWindowAnswer | null {
  if (!isObject(v)) return null;
  if ("ask_id" in v) return readAskAnswer(v);
  const decision =
    (v.type === "settings_request" || v.type === "plugin_request") &&
    typeof v.request_id === "string";
  return decision ? (v as unknown as AskWindowAnswer) : null;
}

/** The op in a known shape, or null. */
function readOp(op: Record<string, unknown>): AskOp | null {
  switch (op.op) {
    case "answer": {
      const answer = readAnswer(op.answer);
      return answer && { op: "answer", answer };
    }
    case "dismiss":
      return typeof op.id === "string" ? { op: "dismiss", id: op.id } : null;
    case "height":
      return typeof op.px === "number" ? { op: "height", px: op.px } : null;
    case "later":
    case "ready":
      return { op: op.op };
    case "shown":
      return typeof op.key === "string" &&
        typeof op.revision === "number" &&
        Number.isFinite(op.revision)
        ? { op: "shown", key: op.key, revision: op.revision }
        : null;
    default:
      return null;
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
        (raw) => {
          const op = isObject(raw) ? readOp(raw) : null;
          if (op) cb(op);
        },
        { scoped: true, own: true },
      );
    },
    listening: core.listening,
    dispose: core.dispose,
  };
}
