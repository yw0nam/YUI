/** Artifact window view stub. */

import type { ArtifactPayload } from "../../io/artifact-types";

export interface ArtifactWindowView {
  show(payload: ArtifactPayload): void;
  enter(side: "left" | "right"): void;
  close(generation: number): void;
  onClose(cb: (generation: number) => void): () => void;
  onPresented(cb: (generation: number, version: number) => void): () => void;
  onOpenLink(cb: (generation: number, version: number, linkId: string) => void): () => void;
  dispose(): void;
}

export function createArtifactWindowView(_deps: {
  mount: HTMLElement;
  startDragging: () => void;
}): ArtifactWindowView {
  return {
    show() {},
    enter() {},
    close() {},
    onClose: () => () => {},
    onPresented: () => () => {},
    onOpenLink: () => () => {},
    dispose() {},
  };
}
