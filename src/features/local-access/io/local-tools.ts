/** The read and search client tools backed by the Rust local access store. */

import type { LocalAccessRequestFrame } from "../../../contract";
import type { ClientTool, ClientToolDefinition } from "../../../io/chat/tools/client-tools";
import type { PetLocalAccessClient } from "./local-access-client";

export interface LocalAccessAskOwner {
  answer(): boolean;
}

export interface LocalAccessAsksPort {
  put(owner: LocalAccessAskOwner, frame: LocalAccessRequestFrame): void;
  remove(owner: LocalAccessAskOwner, id?: string): void;
}

export interface LocalAccessToolsDeps {
  client: Pick<PetLocalAccessClient, "readFile" | "searchFiles" | "wait" | "cancel">;
  /** The active preset, read on every call: main follows the active preset. */
  presetId: () => string;
  /** The pet window's Ask queue where pending folder requests appear. */
  asks: LocalAccessAsksPort;
  /** The character's name shown in the Ask card's title. */
  characterName: () => string;
  /** Shows the status label's OS recovery notice when the OS blocks a folder. */
  onOsPermissionDenied(path: string): void;
  /** Shows the status label's timed-out notice when an Ask card expires. */
  onAccessTimedOut(): void;
}

const emptyDef = (name: string): ClientToolDefinition => ({
  type: "function",
  function: {
    name,
    description: "",
    parameters: { type: "object", properties: {}, additionalProperties: false, required: [] },
  },
});

export function createLocalAccessTools(_deps: LocalAccessToolsDeps): ClientTool[] {
  return [
    { name: "yui_read_file", definition: emptyDef("yui_read_file"), waitMs: 0, execute: async () => "" },
    {
      name: "yui_search_files",
      definition: emptyDef("yui_search_files"),
      waitMs: 0,
      execute: async () => "",
    },
  ];
}
