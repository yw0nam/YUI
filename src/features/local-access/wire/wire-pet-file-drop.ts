/** Pet-window native file drop: drives the drop cue, inspects dropped paths into pills, and activates grants on send. */

import type { AttachedFileContext, DroppedInspectItem } from "../../../contract/local-access";
import type { SubscribeFileDrop } from "../../../io/window/file-drop/file-drop";
import { createLogger } from "../../../logger";
import type { LocalAccessClient } from "../io/local-access-client";

const log = createLogger("wire-pet-file-drop");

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

export function wirePetFileDrop({
  subscribeFileDrop,
  client,
  input,
  presetId,
}: WirePetFileDropDeps): PetFileDropHandle {
  let disposed = false;
  let unlisten: (() => void) | undefined;

  async function handleDrop(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    try {
      const items = await client.inspectDropped(paths);
      if (disposed || items.length === 0) return;
      if (!input.isInputOpen()) input.summonInput();
      input.addFileAttachments(items);
    } catch (err) {
      log.warn("drop.inspect_failed", { error: String(err) });
    }
  }

  async function activateBeforeSend(files: DroppedInspectItem[]): Promise<AttachedFileContext[]> {
    if (files.length === 0) return [];
    return client.grantDropped(
      presetId(),
      files.map((item) => item.path),
    );
  }

  input.setBeforeSubmit?.(activateBeforeSend);

  void subscribeFileDrop((event) => {
    if (disposed) return;
    if (event.type === "enter") {
      input.setDropCueActive(true);
      return;
    }
    if (event.type === "leave") {
      input.setDropCueActive(false);
      return;
    }
    input.setDropCueActive(false);
    void handleDrop(event.paths);
  }).then(
    (stop) => {
      if (disposed) stop();
      else unlisten = stop;
    },
    (err) => log.warn("drop.subscribe_failed", { error: String(err) }),
  );

  return {
    activateBeforeSend,
    dispose() {
      disposed = true;
      unlisten?.();
      unlisten = undefined;
      input.setDropCueActive(false);
      input.setBeforeSubmit?.(null);
    },
  };
}
