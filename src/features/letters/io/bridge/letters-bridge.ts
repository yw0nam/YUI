/** Scoped bus between a pet window and its Letters window. */

import {
  type BridgeTransport,
  createBridgeCore,
  type WindowKind,
} from "../../../../io/bridge/core/bridge-core";

const CH_ENTER = "yui://letters-enter";
const CH_LEAVE = "yui://letters-leave";
const CH_OP = "yui://letters-op";

export type LettersSide = "left" | "right";

/** Pet → page: the sheet is on screen and may show what it has, signed with her name; `resume` returns it to the letter it showed. */
export interface LettersEnter {
  side: LettersSide;
  name: string;
  resume?: boolean;
}

/** Page → pet: its boot, its height, what the user read or threw away, its close and the Things to do button. */
export type LettersOp =
  | { op: "ready" }
  | { op: "height"; px: number }
  | { op: "read"; id: string; written_at: number }
  | { op: "throw_away"; id: string; written_at: number }
  | { op: "close" }
  | { op: "open_things" };

export interface LettersBridge {
  emitEnter(target: string, at: LettersEnter): void;
  onEnter(cb: (at: LettersEnter) => void): () => void;
  emitLeave(target: string): void;
  onLeave(cb: () => void): () => void;
  emitOp(op: LettersOp): void;
  onOp(cb: (op: LettersOp) => void): () => void;
  listening(): Promise<void>;
  dispose(): void;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function readEnter(raw: Record<string, unknown>): LettersEnter | null {
  const { side, name, resume } = raw;
  if (side !== "left" && side !== "right") return null;
  if (typeof name !== "string") return null;
  if (resume !== undefined && typeof resume !== "boolean") return null;
  return resume ? { side, name, resume: true } : { side, name };
}

function readOp(op: Record<string, unknown>): LettersOp | null {
  switch (op.op) {
    case "ready":
      return { op: "ready" };
    case "height":
      return typeof op.px === "number" && Number.isFinite(op.px) && op.px > 0
        ? { op: "height", px: op.px }
        : null;
    case "read":
    case "throw_away":
      return typeof op.id === "string" && op.id !== "" && isTime(op.written_at)
        ? { op: op.op, id: op.id, written_at: op.written_at }
        : null;
    case "close":
      return { op: "close" };
    case "open_things":
      return { op: "open_things" };
    default:
      return null;
  }
}

export function createLettersBridge(
  transport: BridgeTransport | undefined,
  opts: { windowKind: WindowKind; owner?: string },
): LettersBridge {
  const core = createBridgeCore(transport, opts.windowKind);
  const opListeners = new Set<(op: LettersOp) => void>();
  let offOp: (() => void) | null = null;
  return {
    emitEnter(target, at) {
      core.emitTo(target, CH_ENTER, at);
    },
    onEnter(cb) {
      return core.on<unknown>(
        CH_ENTER,
        (raw) => {
          const at = isObject(raw) ? readEnter(raw) : null;
          if (at) cb(at);
        },
        { own: true },
      );
    },
    emitLeave(target) {
      core.emitTo(target, CH_LEAVE, undefined);
    },
    onLeave(cb) {
      return core.on<unknown>(CH_LEAVE, () => cb(), { own: true });
    },
    emitOp(op) {
      if (opts.owner !== undefined) core.emitTo(opts.owner, CH_OP, op);
    },
    onOp(cb) {
      opListeners.add(cb);
      offOp ??= core.on<unknown>(
        CH_OP,
        (raw) => {
          const op = isObject(raw) ? readOp(raw) : null;
          if (!op) return;
          for (const listener of [...opListeners]) listener(op);
        },
        { scoped: true, own: true },
      );
      return () => {
        opListeners.delete(cb);
      };
    },
    listening: core.listening,
    dispose() {
      offOp?.();
      offOp = null;
      opListeners.clear();
      core.dispose();
    },
  };
}
