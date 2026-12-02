/** A pet window's Ask window. */

import type { AskFrames } from "../../bridge/ask/ask-bridge";

export interface AskWindowController {
  send(frames: AskFrames): void;
  show(): void;
  hide(): void;
  close(): void;
  resize(px: number): void;
  isOpen(): boolean;
  onShown(cb: (shown: boolean) => void): () => void;
}
