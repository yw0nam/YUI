/** The five builtin local tools: read, write, edit, search, and run a command. */

import type { ClientTool } from "../../../io/chat/tools/client-tools";
import type { RequestLocalAccess } from "../../../contract/local-access";
import type { LocalAccessClient } from "./local-access-client";

export interface LocalAccessToolsDeps {
  client: LocalAccessClient;
  /** The active preset, read on every call: main follows the active preset. */
  presetId: () => string;
  /** Asks the user before an ungranted folder or command runs. */
  requestAccess: RequestLocalAccess;
  /** Lets the client's status label offer OS recovery when a blocked folder denies access. */
  onOsPermissionDenied(path: string): void;
}

export function createLocalAccessTools(_deps: LocalAccessToolsDeps): ClientTool[] {
  return [];
}