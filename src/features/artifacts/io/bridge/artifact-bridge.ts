/** Bridge types stub between a pet window and its Artifact window. */

import type { ArtifactPayload } from "../artifact-types";

export type { ArtifactPayload };

export type ArtifactOp =
  | { op: "ready" }
  | { op: "close"; generation: number }
  | { op: "presented"; generation: number; version: number }
  | { op: "open_link"; generation: number; version: number; linkId: string };

export interface ArtifactBridge {
  emitShow(target: string, payload: ArtifactPayload): void;
  onShow(cb: (payload: ArtifactPayload) => void): () => void;
  emitEnter(target: string, side: "left" | "right"): void;
  onEnter(cb: (side: "left" | "right") => void): () => void;
  emitClose(target: string, generation: number): void;
  onClose(cb: (generation: number) => void): () => void;
  emitOp(op: ArtifactOp): void;
  onOp(cb: (op: ArtifactOp) => void): () => void;
  listening(): Promise<void>;
  dispose(): void;
}
