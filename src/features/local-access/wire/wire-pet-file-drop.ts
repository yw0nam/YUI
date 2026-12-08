/** Pet-window native file drop: the drop cue, the held pills, and the send gate that activates them. */

import type { ActivateDroppedResult, DroppedItem } from "../../../contract";
import type { SubscribeFileDrop } from "../../../io/window/file-drop/file-drop";
import type { SubmitGate } from "../../../ui/surfaces/submit-gate";
import type { DropCue } from "../ui/drop-cue/drop-cue";

/** The composer calls the drop wire drives. */
export interface PetFileDropSurfaces {
  summonInput(): void;
  setFilePills(items: DroppedItem[]): void;
  onFileRemove(cb: (token: string) => void): void;
  showInputError(message: string, action?: { label: string; onClick(): void }): void;
  setSubmitGate(gate: SubmitGate | null): void;
}

/** The local access commands the drop wire runs. */
export interface PetFileDropClient {
  takeDropped(presetId: string): Promise<DroppedItem[]>;
  activateDropped(presetId: string, tokens: string[]): Promise<ActivateDroppedResult>;
  discardDropped(tokens: string[]): Promise<void>;
}

export interface WirePetFileDropDeps {
  subscribeFileDrop: SubscribeFileDrop;
  client: PetFileDropClient;
  surfaces: PetFileDropSurfaces;
  /** The preset current when a drop or a send happens, so main follows preset switches. */
  presetIdForWindow: () => string;
  /** Mounted over the stage, which is the cue's positioned host. */
  cue: Pick<DropCue, "show" | "hide" | "dispose">;
  unifiedShown: { get(): boolean; subscribe(cb: (shown: boolean) => void): () => void };
  setUnifiedEnabled(enabled: boolean): void;
  /** Both stop sources: the composer's and the unified window's. */
  onStop(cb: () => void): () => void;
  onSessionReset(cb: (presetId: string) => void): () => void;
}

export function wirePetFileDrop(_deps: WirePetFileDropDeps): { dispose(): void } {
  return {
    dispose() {},
  };
}
