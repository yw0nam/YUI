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
export type LettersFrom = "mark" | "menu";

/** Pet → page: the sheet is on screen and may show what it has; `resume` returns it to the letter it showed. */
export interface LettersEnter {
  side: LettersSide;
  from: LettersFrom;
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
  const { side, from, resume } = raw;
  if ((side !== "left" && side !== "right") || (from !== "mark" && from !== "menu")) return null;
  if (resume !== undefined && typeof resume !== "boolean") return null;
  return resume ? { side, from, resume: true } : { side, from };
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
  const enterListeners = new Set<(at: LettersEnter) => void>();
  const leaveListeners = new Set<() => void>();
  const opListeners = new Set<(op: LettersOp) => void>();
  let offEnter: (() => void) | null = null;
  let offLeave: (() => void) | null = null;
  let offOp: (() => void) | null = null;

  return {
    emitEnter(target, at) {
      core.emitTo(target, CH_ENTER, at);
    },
    onEnter(cb) {
      enterListeners.add(cb);
      offEnter ??= core.on<unknown>(
        CH_ENTER,
        (raw) => {
          const at = isObject(raw) ? readEnter(raw) : null;
          if (!at) return;
          for (const listener of [...enterListeners]) listener(at);
        },
        { own: true },
      );
      return () => {
        enterListeners.delete(cb);
      };
    },
    emitLeave(target) {
      core.emitTo(target, CH_LEAVE, undefined);
    },
    onLeave(cb) {
      leaveListeners.add(cb);
      offLeave ??= core.on<unknown>(
        CH_LEAVE,
        () => {
          for (const listener of [...leaveListeners]) listener();
        },
        { own: true },
      );
      return () => {
        leaveListeners.delete(cb);
      };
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
      offEnter?.();
      offLeave?.();
      offOp?.();
      offEnter = null;
      offLeave = null;
      offOp = null;
      enterListeners.clear();
      leaveListeners.clear();
      opListeners.clear();
      core.dispose();
    },
  };
}
