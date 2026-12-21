/** Artifact window controller stub. */

import type { ScreenRect } from "../../../../contract";
import type { ShowArtifactInput } from "../artifact-types";
import type { ArtifactBridge } from "../bridge/artifact-bridge";

export interface ArtifactWindowState {
  last: { id: string; title: string } | null;
  open: boolean;
}

export interface ArtifactWindowController {
  show(input: ShowArtifactInput): Promise<{ id: string; updated: boolean } | { error: string }>;
  reopen(): Promise<{ id: string; updated: boolean } | { error: string }>;
  close(): void;
  clearHistory(): void;
  isOpen(): boolean;
  onState(cb: (state: ArtifactWindowState) => void): () => void;
  dispose(): void;
}

export function createArtifactWindowController(_deps: {
  presetId: string | null;
  rect(): Promise<ScreenRect & { side: "left" | "right" }>;
  bridge: Pick<ArtifactBridge, "emitShow" | "emitEnter" | "emitClose" | "onOp">;
  openUrl(url: string): Promise<void>;
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
}): ArtifactWindowController {
  return {
    show: async () => ({ error: "unimplemented" }),
    reopen: async () => ({ error: "unimplemented" }),
    close() {},
    clearHistory() {},
    isOpen: () => false,
    onState: () => () => {},
    dispose() {},
  };
}
