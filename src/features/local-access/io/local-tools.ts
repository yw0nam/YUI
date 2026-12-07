/** The five builtin local tools: read, write, edit, search, and run a command. */

import type {
  LocalAccessRequestKind,
  LocalOpResponse,
  RequestLocalAccess,
} from "../../../contract/local-access";
import {
  type ClientTool,
  type ClientToolDefinition,
  type ClientToolResult,
  TURN_STOPPED,
} from "../../../io/chat/tools/client-tools";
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

type NeedsGrant = Extract<LocalOpResponse, { status: "needs_grant" }>;
type ToolArgs = Record<string, unknown>;

const WHY_DESCRIPTION = "why this call is made, shown when the user is asked for access";

const stringArg = (args: ToolArgs, key: string): string => String(args[key] ?? "");
const numberArg = (args: ToolArgs, key: string): number | undefined =>
  typeof args[key] === "number" ? args[key] : undefined;
const booleanArg = (args: ToolArgs, key: string): boolean | undefined =>
  typeof args[key] === "boolean" ? args[key] : undefined;
const whyArg = (args: ToolArgs): string | undefined =>
  typeof args.why === "string" && args.why !== "" ? args.why : undefined;

function definition(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
): ClientToolDefinition {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties: { ...properties, why: { type: "string", description: WHY_DESCRIPTION } },
        additionalProperties: false,
        required,
      },
    },
  };
}

/** Whether an exec result failed: an error line, a non-zero exit, or a timeout. */
function execFailed(text: string): boolean {
  if (text.startsWith("error:")) return true;
  try {
    const output = JSON.parse(text) as { exit_code?: number | null; timed_out?: boolean };
    return (
      output.timed_out === true || (typeof output.exit_code === "number" && output.exit_code !== 0)
    );
  } catch {
    return false;
  }
}

export function createLocalAccessTools({
  client,
  presetId,
  requestAccess,
  onOsPermissionDenied,
}: LocalAccessToolsDeps): ClientTool[] {
  function result(response: LocalOpResponse): ClientToolResult {
    switch (response.status) {
      case "ok":
        return response.images ? { text: response.text, images: response.images } : response.text;
      case "os_permission_denied":
        onOsPermissionDenied(response.path);
        return `error: OS denied access to ${response.path}`;
      case "error":
        return `error: ${response.message}`;
      case "needs_grant":
        return "error: access was not granted";
    }
  }

  async function ask(
    need: NeedsGrant,
    preset: string,
    command: string | undefined,
    why: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<ClientToolResult | "retry"> {
    const request = {
      kind: need.kind,
      folder_path: need.folder_path,
      ...(command === undefined ? {} : { command }),
      ...(why === undefined ? {} : { why }),
    };
    const decision = signal ? await requestAccess(request, signal) : await requestAccess(request);
    if (decision === "no answer") return "no answer";
    if (!decision.allow) return decision.note ? `denied: ${decision.note}` : "denied";
    if (need.kind === "exec") await client.grantExec(preset);
    else await client.grantFolder(preset, need.folder_path, scopeFor(need.kind));
    return "retry";
  }

  async function run(
    call: (preset: string) => Promise<LocalOpResponse>,
    command?: string,
    why?: string,
    signal?: AbortSignal,
  ): Promise<ClientToolResult> {
    if (signal?.aborted) return TURN_STOPPED;
    const preset = presetId();
    try {
      let response = await call(preset);
      if (response.status === "needs_grant") {
        const outcome = await ask(response, preset, command, why, signal);
        if (outcome !== "retry") return signal?.aborted ? TURN_STOPPED : outcome;
        response = await call(preset);
      }
      return result(response);
    } catch (error) {
      return `error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  return [
    {
      name: "yui_read_file",
      definition: definition(
        "yui_read_file",
        "Read a local UTF-8 text file, list a directory, or return a PNG/JPEG image. Paths are absolute.",
        {
          path: { type: "string", description: "absolute file or directory path" },
          offset: { type: "integer", description: "1-based first line, or first directory entry" },
          limit: { type: "integer", description: "most lines or directory entries to return" },
        },
        ["path"],
      ),
      waitMs: 70_000,
      execute: (args, signal) =>
        run(
          (preset) =>
            client.readFile(
              preset,
              stringArg(args, "path"),
              numberArg(args, "offset"),
              numberArg(args, "limit"),
            ),
          undefined,
          whyArg(args),
          signal,
        ),
    },
    {
      name: "yui_write_file",
      definition: definition(
        "yui_write_file",
        "Write UTF-8 text to a local file, replacing its contents. Paths are absolute.",
        {
          path: { type: "string", description: "absolute file path" },
          content: { type: "string", description: "the new file contents" },
        },
        ["path", "content"],
      ),
      waitMs: 70_000,
      execute: (args, signal) =>
        run(
          (preset) => client.writeFile(preset, stringArg(args, "path"), stringArg(args, "content")),
          undefined,
          whyArg(args),
          signal,
        ),
    },
    {
      name: "yui_edit_file",
      definition: definition(
        "yui_edit_file",
        "Replace one exact substring in a local UTF-8 file. old_string must match exactly once. Paths are absolute.",
        {
          path: { type: "string", description: "absolute file path" },
          old_string: { type: "string", description: "the exact text to replace, matched once" },
          new_string: { type: "string", description: "the text to put in its place" },
        },
        ["path", "old_string", "new_string"],
      ),
      waitMs: 70_000,
      execute: (args, signal) =>
        run(
          (preset) =>
            client.editFile(
              preset,
              stringArg(args, "path"),
              stringArg(args, "old_string"),
              stringArg(args, "new_string"),
            ),
          undefined,
          whyArg(args),
          signal,
        ),
    },
    {
      name: "yui_search_files",
      definition: definition(
        "yui_search_files",
        "Search file names and UTF-8 lines under a local folder. Literal text by default. Paths are absolute.",
        {
          path: { type: "string", description: "absolute directory path" },
          query: { type: "string", description: "the text or pattern to find" },
          regex: { type: "boolean", description: "treat query as a regular expression" },
        },
        ["path", "query"],
      ),
      waitMs: 70_000,
      execute: (args, signal) =>
        run(
          (preset) =>
            client.searchFiles(
              preset,
              stringArg(args, "path"),
              stringArg(args, "query"),
              booleanArg(args, "regex"),
            ),
          undefined,
          whyArg(args),
          signal,
        ),
    },
    {
      name: "yui_exec",
      definition: definition(
        "yui_exec",
        "Run a non-interactive local command and return exit code, timed out, stdout, stderr and truncated as JSON. Runs with the user's OS permissions.",
        {
          command: { type: "string", description: "the command to run" },
          cwd: { type: "string", description: "absolute starting directory" },
          timeout_ms: {
            type: "integer",
            description: "how long to wait before the command is stopped",
          },
        },
        ["command", "cwd"],
      ),
      waitMs: 130_000,
      failed: execFailed,
      execute: async (args, signal) => {
        const callId = crypto.randomUUID();
        const cancel = (): void => {
          void client.cancelExec(callId).catch(() => {});
        };
        if (signal?.aborted) return TURN_STOPPED;
        signal?.addEventListener("abort", cancel, { once: true });
        try {
          const result = await run(
            (preset) =>
              client.exec(
                preset,
                callId,
                stringArg(args, "command"),
                stringArg(args, "cwd"),
                numberArg(args, "timeout_ms"),
              ),
            stringArg(args, "command"),
            whyArg(args),
            signal,
          );
          return signal?.aborted ? TURN_STOPPED : result;
        } finally {
          signal?.removeEventListener("abort", cancel);
        }
      },
    },
  ];
}

function scopeFor(kind: LocalAccessRequestKind): "read" | "read_write" {
  return kind === "folder_write" ? "read_write" : "read";
}
