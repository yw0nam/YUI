/** Fixed local-access ports for tests that declare the tools without touching the shell. */

import type { LocalAccessRequestResult, LocalOpResponse } from "../../../contract/local-access";
import type { LocalAccessClient } from "./local-access-client";

export function stubLocalAccessClient(
  overrides: Partial<LocalAccessClient> = {},
): LocalAccessClient {
  const ok = async (): Promise<LocalOpResponse> => ({ status: "ok", text: "ok" });
  return {
    inspectDropped: async () => [],
    grantDropped: async () => [],
    grantFolder: async () => {},
    grantExec: async () => {},
    list: async () => [],
    takeBack: async () => {},
    takeBackAll: async () => {},
    clearPreset: async () => {},
    readFile: ok,
    writeFile: ok,
    editFile: ok,
    searchFiles: ok,
    exec: ok,
    cancelExec: async () => {},
    onSnapshot: () => () => {},
    ...overrides,
  };
}

/** What the pet window hands the local tools, with an answer that grants nothing. */
export function stubLocalAccess(overrides: { client?: LocalAccessClient } = {}) {
  return {
    client: overrides.client ?? stubLocalAccessClient(),
    requestAccess: async (): Promise<LocalAccessRequestResult> => "no answer",
    onOsPermissionDenied: (_path: string): void => {},
  };
}
