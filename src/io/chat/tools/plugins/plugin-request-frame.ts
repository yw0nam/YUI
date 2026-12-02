/** The Plugin request the Ask slot shows and the decision it returns. */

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

/** A Plugin request as the Ask slot draws it: the client raises it, so it never crosses the push transport. */
export interface PluginRequestFrame {
  type: "plugin_request";
  request_id: string;
  /** The character's name, as the card's title shows it. */
  name: string;
  kind: "add" | "update" | "remove";
  plugin: PluginRequestPlugin;
  /** The approval token's generation the host checks before it writes; null when no entry has the id. */
  expected_generation: number | null;
  /** After Allow: busy while the host works, failed with its reason, or stopped by the turn. */
  phase?: "busy" | "failed" | "stopped";
  reason?: string;
  /** Epoch ms; set when the frame heads the queue, never while it has a phase. */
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
export type PluginRequest = Pick<PluginRequestFrame, "kind" | "plugin" | "expected_generation">;

/** Allowed with a value for each declared secret the user typed, denied, unanswered, or refused while another request waits. */
export type PluginDecision = { secrets: Record<string, string> } | "denied" | "no answer" | "busy";

/** How the host's work after Allow ended: the card leaves, or shows the reason first. */
export type PluginOutcome = { ok: true } | { ok: false; reason: string };

/** Asks the user once; the signal withdraws the ask. After Allow the card stays busy until `settle`. */
export type RequestPlugin = (
  request: PluginRequest,
  signal: AbortSignal,
) => Promise<{ decision: PluginDecision; settle(outcome: PluginOutcome): void }>;
