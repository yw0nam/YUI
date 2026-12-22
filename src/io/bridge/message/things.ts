/** What the Things to do list exchanges between its window and the character window. */

import type { FocusChoice } from "../../../settings/rest/rest-choices";

/** `none`: no chat address is set. `plain`: a chat server with no agent. `agent`: a WebSocket agent. */
export type ThingsAvailability = "none" | "plain" | "agent";

export type ThingsPick =
  | { kind: "request"; text: string }
  | { kind: "focus"; choice: FocusChoice; goal?: string }
  | { kind: "connect" };
