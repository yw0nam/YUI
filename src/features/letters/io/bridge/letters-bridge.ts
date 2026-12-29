/** Scoped bus between a pet window and its Letters window. */

import type { BridgeTransport, WindowKind } from "../../../../io/bridge/core/bridge-core";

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

export function createLettersBridge(
  _transport: BridgeTransport | undefined,
  _opts: { windowKind: WindowKind; owner?: string },
): LettersBridge {
  return {
    emitEnter() {},
    onEnter: () => () => {},
    emitLeave() {},
    onLeave: () => () => {},
    emitOp() {},
    onOp: () => () => {},
    listening: () => Promise.resolve(),
    dispose() {},
  };
}
