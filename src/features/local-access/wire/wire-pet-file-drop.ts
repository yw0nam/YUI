/** Pet-window native file drop: drives the drop cue, inspects dropped paths into pills, and activates grants on send. */

import type { AttachedFileContext, DroppedInspectItem } from "../../../contract/local-access";
import type { SubscribeFileDrop } from "../../../io/window/file-drop/file-drop";
import type { LocalAccessClient } from "../io/local-access-client";

export interface PetFileDropInput {
  isInputOpen(): boolean;
  summonInput(): void;
  addFileAttachments(items: DroppedInspectItem[]): void;
  setDropCueActive(on: boolean): void;
  setBeforeSubmit?(
    fn: ((files: DroppedInspectItem[]) => Promise<AttachedFileContext[]>) | null,
  ): void;
}

export interface WirePetFileDropDeps {
  subscribeFileDrop: SubscribeFileDrop;
  client: Pick<LocalAccessClient, "inspectDropped" | "grantDropped">;
  input: PetFileDropInput;
  /** Current preset id, read on send so main follows preset switches. */
  presetId: () => string;
}

export interface PetFileDropHandle {
  /** Grants dropped paths for the current preset right before turn dispatch. */
  activateBeforeSend(files: DroppedInspectItem[]): Promise<AttachedFileContext[]>;
  dispose(): void;
}

export function wirePetFileDrop(_deps: WirePetFileDropDeps): PetFileDropHandle {
  return {
    async activateBeforeSend() {
      return [];
    },
    dispose() {},
  };
}
