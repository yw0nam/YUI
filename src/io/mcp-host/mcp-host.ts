/** The webview side of the MCP host: its latest snapshot, the calling window's call, cancel, skill and agent plugin commands, and the settings window's managing commands. */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createLogger } from "../../logger";
import { isTauri } from "../../tauri-env";

/** One declared tool of a running server, as `tools/list` gave it. */
export interface PluginHostTool {
  name: string;
  server: string;
  description: string | null;
  inputSchema: Record<string, unknown>;
  meta: Record<string, unknown> | null;
}

/** Why a plugin failure happened, set where the host makes the error. */
export type PluginErrorCode =
  | "network_error"
  | "incompatible_platform"
  | "checksum_mismatch"
  | "start_timeout";

/** A `plugin_host_catalog` or `plugin_host_install` rejection: the cause's code when known, and the host's English text. */
export interface HostError {
  code?: PluginErrorCode;
  message: string;
}

/** Reads a rejection as a `HostError`: an object with a string message as it is, anything else by String. */
export function hostError(err: unknown): HostError {
  if (
    typeof err === "object" &&
    err !== null &&
    typeof (err as { message?: unknown }).message === "string"
  )
    return err as HostError;
  return { message: String(err) };
}

export interface PluginHostServer {
  /** `<pluginId>/<serverName>`. */
  id: string;
  name: string;
  status: "starting" | "running" | "failed" | "exited" | "stopped";
  /** The start step a `failed` server stopped at. */
  phase: "spawn" | "initialize" | "list" | null;
  reason: string | null;
  code?: PluginErrorCode;
  /** The launch command and its arguments after placeholder expansion. */
  command: string;
}

/** One declared skill of an enabled, consented plugin. */
export interface PluginHostSkill {
  name: string;
  description: string;
  /** False leaves the skill out of the yui_run listing. */
  modelInvocable?: boolean;
  /** False leaves the skill out of the `/` list. */
  userInvocable?: boolean;
  argumentHint?: string | null;
  /** Another holder keeps the name for `help()`; the skill still runs as a Skill command. */
  hidden?: boolean;
}

/** A tool or skill name another holder (`"builtin"` or a plugin id) keeps first. */
export interface PluginHostHidden {
  kind: "tool" | "skill";
  name: string;
  holder: string;
}

export interface PluginHostPlugin {
  id: string;
  version: string | null;
  description: string | null;
  source: "local" | "official" | "community" | "agent";
  path: string;
  enabled: boolean;
  consented: boolean;
  /** Why the manifest could not be read. */
  error: string | null;
  servers: PluginHostServer[];
  tools: PluginHostTool[];
  skills: PluginHostSkill[];
  hidden: PluginHostHidden[];
  /** The preset id whose agent added the plugin; null for any other source. */
  addedBy?: string | null;
}

/** The host's published state, as `plugin_host_snapshot` and the snapshot event send it. */
export interface PluginHostSnapshot {
  revision: number;
  plugins: PluginHostPlugin[];
}

/** One entry of the plugin catalog. */
export interface CatalogEntry {
  id: string;
  source: "official" | "community";
  version: string | null;
  summary: string | null;
  error: string | null;
  code?: PluginErrorCode;
}

/** An MCP `tools/call` result, content blocks unchanged. */
export interface PluginToolResult {
  content: Array<Record<string, unknown>>;
  isError: boolean;
}

/** A plugin as an agent hands it to `yui.plugins.add`; `secrets` lists key names, never values. */
export interface AgentSpec {
  name: string;
  description: string;
  mcpServers: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>;
  files?: Record<string, string>;
  secrets?: string[];
}

/** The stored generation a change was allowed against; null when no plugin had the id. */
export interface AgentApproval {
  id: string;
  generation: number | null;
}

/** What `plugin_host_agent_preview` states about a put, for the Plugin request. */
export interface AgentPreview {
  approval: AgentApproval;
  servers: { name: string; command: string; was: string | null }[];
  files: { path: string; bytes: number }[];
  filesChanged: string[] | null;
  env: string[];
  secrets: { name: string; saved: boolean }[];
  skills: string[];
}

/** The new generation's servers when none is starting any more, or at the deadline. */
export interface AgentOutcome {
  revision: number;
  servers: {
    name: string;
    status: PluginHostServer["status"];
    phase?: NonNullable<PluginHostServer["phase"]>;
    reason?: string;
    code?: PluginErrorCode;
  }[];
  tools: string[];
  /** The plugin log's tail, only when a server is not running. */
  logTail?: string[];
}

export interface McpHost {
  /** The newest snapshot seen; null until the first arrives and always outside Tauri. */
  snapshot(): PluginHostSnapshot | null;
  /** Rejects with the host's string (unknown tool, timeout, cancel, server error). */
  call(callId: string, name: string, args: unknown): Promise<PluginToolResult>;
  cancel(callId: string): Promise<void>;
  /** The skill's SKILL.md body, or a sibling's for `<skill>/<file>.md`; with `pluginId`, that plugin's skill, also one another plugin's skill of the same name hides. Rejects `unknown plugin skill: …`, `invalid skill file: …` or `unknown skill file: …`. */
  skill(name: string, pluginId?: string): Promise<string>;
  /** Called with each snapshot newer than the one kept; returns the unsubscribe. */
  subscribe(listener: (snapshot: PluginHostSnapshot) => void): () => void;
  /** Reads the host's snapshot now and keeps it when it is newer. */
  readSnapshot(): Promise<PluginHostSnapshot>;
  /** Rejects `invalid <field>: <why>` or `id taken`. */
  agentPreview(spec: AgentSpec): Promise<AgentPreview>;
  agentToken(pluginId: string): Promise<AgentApproval>;
  /** `deadlineMs` is what is left of the post-Allow deadline; rejects with the host's string. */
  agentPut(
    spec: AgentSpec,
    secrets: Record<string, string>,
    approval: AgentApproval,
    deadlineMs: number,
  ): Promise<AgentOutcome>;
  agentRemove(approval: AgentApproval, deadlineMs: number): Promise<void>;
}

/** The settings window's managing commands; `catalog` and `install` reject with a `HostError`, the rest with the host's string. */
export interface McpHostManage {
  /** Rejects with a `HostError`. */
  catalog(): Promise<CatalogEntry[]>;
  /** Rejects with a `HostError`. */
  install(pluginId: string): Promise<void>;
  remove(pluginId: string): Promise<void>;
  enable(pluginId: string): Promise<void>;
  disable(pluginId: string): Promise<void>;
  /** The added plugin's id; null when the folder picker is dismissed. */
  addLocal(): Promise<string | null>;
  retry(serverId: string): Promise<void>;
  logTail(pluginId: string): Promise<string[]>;
  /** Opens the host's plugin log folder in the OS file manager. */
  revealLog(): Promise<void>;
}

export const mcpHostManage: McpHostManage = {
  catalog: () => invoke<CatalogEntry[]>("plugin_host_catalog"),
  install: (pluginId) => invoke<void>("plugin_host_install", { pluginId }),
  remove: (pluginId) => invoke<void>("plugin_host_remove", { pluginId }),
  enable: (pluginId) => invoke<void>("plugin_host_enable", { pluginId }),
  disable: (pluginId) => invoke<void>("plugin_host_disable", { pluginId }),
  addLocal: () => invoke<string | null>("plugin_host_add_local"),
  retry: (serverId) => invoke<void>("plugin_host_retry", { serverId }),
  logTail: (pluginId) => invoke<string[]>("plugin_host_log_tail", { pluginId }),
  revealLog: () => invoke<void>("plugin_host_reveal_log"),
};

const log = createLogger("mcp-host");

export function createMcpHost(): McpHost & { dispose(): void } {
  let latest: PluginHostSnapshot | null = null;
  const listeners = new Set<(snapshot: PluginHostSnapshot) => void>();
  let unlisten: (() => void) | undefined;
  let disposed = false;

  const keep = (snapshot: PluginHostSnapshot): void => {
    if (latest !== null && snapshot.revision <= latest.revision) return;
    latest = snapshot;
    for (const listener of listeners) listener(snapshot);
  };

  const readSnapshot = async (): Promise<PluginHostSnapshot> => {
    const snapshot = await invoke<PluginHostSnapshot>("plugin_host_snapshot");
    keep(snapshot);
    return snapshot;
  };

  // The read follows the subscription, so no event is lost between the two.
  const read = (): void => {
    void readSnapshot().catch((err) => log.warn("snapshot.invoke_failed", { error: String(err) }));
  };

  if (isTauri()) {
    void listen<PluginHostSnapshot>("plugin-host-snapshot", (event) => keep(event.payload)).then(
      (stop) => {
        if (disposed) stop();
        else unlisten = stop;
        read();
      },
      (err) => {
        log.warn("snapshot.listen_failed", { error: String(err) });
        read();
      },
    );
  }

  return {
    snapshot: () => latest,
    call: (callId, name, args) =>
      invoke<PluginToolResult>("plugin_host_call", { callId, name, arguments: args }),
    cancel: (callId) => invoke<void>("plugin_host_cancel", { callId }),
    skill: (name, pluginId) => invoke<string>("plugin_host_skill", { name, pluginId }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    readSnapshot,
    agentPreview: (spec) => invoke<AgentPreview>("plugin_host_agent_preview", { spec }),
    agentToken: (pluginId) => invoke<AgentApproval>("plugin_host_agent_token", { pluginId }),
    agentPut: (spec, secrets, approval, deadlineMs) =>
      invoke<AgentOutcome>("plugin_host_agent_put", {
        spec,
        secrets,
        approval,
        deadlineMs,
      }),
    agentRemove: (approval, deadlineMs) =>
      invoke<void>("plugin_host_agent_remove", { approval, deadlineMs }),
    dispose: () => {
      disposed = true;
      unlisten?.();
    },
  };
}
