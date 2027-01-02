/** The Plugin request the Ask window shows and the decision it returns. */

import type { PluginErrorCode } from "../../../mcp-host/mcp-host";

/** What an agent asks to add, update or remove, as the MCP host's preview states it; it never holds a secret value. */
export interface PluginRequestPlugin {
  id: string;
  description: string;
  /** Each server's launch text, and on an update its old launch text when that changed. */
  servers: { name: string; command: string; was: string | null }[];
  files: { path: string; bytes: number }[];
  /** On an update, the files whose content changed; null on an add or a remove. */
  filesChanged?: string[] | null;
  env: string[];
  secrets: { name: string; saved: boolean }[];
  skills: string[];
}

/** A Plugin request as the Ask window draws it: the client raises it, so it never crosses the WebSocket transport. */
export interface PluginRequestFrame {
  type: "plugin_request";
  request_id: string;
  /** The character's name, as the card's title shows it. */
  name: string;
  kind: "add" | "update" | "remove";
  plugin: PluginRequestPlugin;
  /** The approval token's generation the host checks before it writes; null when no entry has the id. */
  expected_generation: number | null;
  /** The agent's why for the request, quoted on the card. */
  why?: string;
  /** Past its answer: busy while the host works, then done or failed with its reason; or expired unanswered, or stopped by the turn. */
  phase?: "busy" | "done" | "failed" | "expired" | "stopped";
  reason?: string;
  /** The failure's code when the host gave one. */
  code?: PluginErrorCode;
  /** Epoch ms; set on arrival, never while it has a phase. */
  expires_at?: number;
}

/** The user's pick on one Plugin request, with the values typed for its secrets on Allow. */
export interface PluginRequestDecision {
  type: "plugin_request";
  request_id: string;
  allow: boolean;
  secrets?: Record<string, string>;
}

/** What the caller asks: the frame's facts, without what the owner stamps. */
export type PluginRequest = Pick<
  PluginRequestFrame,
  "kind" | "plugin" | "expected_generation" | "why"
>;

/** Allowed with a value for each declared secret the user typed, denied, or unanswered. */
export type PluginDecision = { secrets: Record<string, string> } | "denied" | "no answer";

/** How the host's work after Allow ended: the card shows done, or the reason and code until the user dismisses it. */
export type PluginOutcome = { ok: true } | { ok: false; reason: string; code?: PluginErrorCode };

/** Asks the user once; the signal withdraws the ask. After Allow the card stays busy until `settle`. */
export type RequestPlugin = (
  request: PluginRequest,
  signal: AbortSignal,
) => Promise<{ decision: PluginDecision; settle(outcome: PluginOutcome): void }>;
