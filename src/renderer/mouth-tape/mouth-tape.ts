/** The Mouth tape: an X of tape on her head bone, shown while one of her lines is on the bubble. */

import type { VRM } from "@pixiv/three-vrm";

export interface MouthTapeDeps {
  document: Pick<Document, "createElement">;
}

export interface MouthTape {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  /** Shows or hides the tape; no-op while the loaded VRM gave no mouth. */
  set(on: boolean): void;
  step(dt: number): void;
  isConverging(): boolean;
  dispose(): void;
}

/** Creates the Mouth tape participant for one renderer. */
export function createMouthTape(_deps: MouthTapeDeps): MouthTape {
  return {
    onVrmLoaded() {},
    onVrmDisposed() {},
    set() {},
    step() {},
    isConverging: () => false,
    dispose() {},
  };
}
