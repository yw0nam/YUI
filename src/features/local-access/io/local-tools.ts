/** The local read, write, edit, search and exec client tools backed by the Rust local access store. */

import type {
  LocalAccessOutcome,
  LocalAccessRequest,
  LocalAccessRequestFrame,
  LocalOpResponse,
} from "../../../contract";
import {
  type ClientTool,
  type ClientToolDefinition,
  type ClientToolResult,
  TURN_STOPPED,
} from "../../../io/chat/tools/client-tools";
import { ASK_LINGER_MS } from "../../../io/chat/tools/run/settings-request-frame";
import type { PetLocalAccessClient } from "./local-access-client";

export interface LocalAccessAskOwner {
  answer(): boolean;
}

export interface LocalAccessAsksPort {
  put(owner: LocalAccessAskOwner, frame: LocalAccessRequestFrame): void;
  remove(owner: LocalAccessAskOwner, id?: string): void;
}

/** How a yui_exec call ended, for the status label's notice. */
export type ExecEnd =
  | { kind: "failed"; code: number }
  | { kind: "timed_out" }
  | { kind: "stopped" }
  | { kind: "not_run" };

export interface LocalAccessToolsDeps {
  client: Pick<
    PetLocalAccessClient,
    | "readFile"
    | "searchFiles"
    | "writeFile"
    | "editFile"
    | "exec"
    | "cancelExec"
    | "wait"
    | "cancel"
  >;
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
  /** Shows the status label's notice for a finished yui_exec call. */
  onExecEnded(end: ExecEnd): void;
}

type ToolArgs = Record<string, unknown>;

const WHY_DESCRIPTION = "why this call is made, shown when the user is asked for access";
/** 60 s Ask card plus up to 10 s for the operation after Allow. */
const TOOL_WAIT_MS = 70_000;
/** 60 s Ask card, 60 s of command, and 10 s for the 2 s drain and the IPC. */
const EXEC_WAIT_MS = 130_000;

const stringArg = (args: ToolArgs, key: string): string => String(args[key] ?? "");
/** The string arguments a tool requires, or the first key's error: absence here must not reach Rust. */
function requiredStrings(args: ToolArgs, keys: readonly string[]): Record<string, string> | string {
  for (const key of keys) {
    if (typeof args[key] !== "string") return `error: ${key} must be a string`;
  }
  return args as Record<string, string>;
}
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

function formatError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith("error: ") ? message : `error: ${message}`;
}

/** The ending a yui_exec result JSON reports, or null for an exit that needs no notice. */
function execEndedFrom(text: string): ExecEnd | null {
  try {
    const parsed = JSON.parse(text) as { exit_code?: unknown; timed_out?: unknown };
    if (parsed.timed_out === true) return { kind: "timed_out" };
    if (typeof parsed.exit_code === "number" && parsed.exit_code !== 0) {
      return { kind: "failed", code: parsed.exit_code };
    }
  } catch {
    // Not the exec result JSON.
  }
  return null;
}

export function createLocalAccessTools({
  client,
  presetId,
  asks,
  characterName,
  onOsPermissionDenied,
  onAccessTimedOut,
  onExecEnded,
}: LocalAccessToolsDeps): ClientTool[] {
  function result(response: LocalOpResponse): ClientToolResult {
    switch (response.status) {
      case "ok":
        return response.images ? { text: response.text, images: response.images } : response.text;
      case "os_permission_denied":
        onOsPermissionDenied(response.path);
        return `error: OS denied access to ${response.path}`;
      case "error":
        return response.message;
      case "needs_access":
        return "error: access was not granted";
    }
  }

  async function waitWithAbort(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<LocalAccessOutcome> {
    const waiting = client.wait(requestId);
    if (!signal) return waiting;
    return new Promise<LocalAccessOutcome>((resolve, reject) => {
      const onAbort = (): void => {
        void client.cancel(requestId).catch(() => {});
        // Swallow late wait failures after abort already settled this call.
        void waiting.catch(() => {});
        resolve({ outcome: "stopped" });
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      waiting.then(
        (outcome) => {
          signal.removeEventListener("abort", onAbort);
          resolve(outcome);
        },
        (error) => {
          signal.removeEventListener("abort", onAbort);
          reject(error);
        },
      );
    });
  }

  async function askAndRetry(
    request: LocalAccessRequest,
    retry: () => Promise<LocalOpResponse>,
    onceRetry: ((request: LocalAccessRequest) => Promise<LocalOpResponse>) | undefined,
    signal: AbortSignal | undefined,
    onExpired: (() => ClientToolResult) | undefined,
  ): Promise<ClientToolResult> {
    if (signal?.aborted) {
      void client.cancel(request.id).catch(() => {});
      return TURN_STOPPED;
    }
    // The Ask window answers Rust directly, so the queue owner rejects bridge answers.
    const owner: LocalAccessAskOwner = { answer: () => false };
    const frame: LocalAccessRequestFrame = {
      type: "local_access_request",
      request_id: request.id,
      name: characterName(),
      kind: request.kind,
      folder_path: request.folder_path,
      target_path: request.target_path,
      ...(request.command === undefined ? {} : { command: request.command }),
      ...(request.why === undefined ? {} : { why: request.why }),
      expires_at: request.deadline,
    };
    asks.put(owner, frame);
    let outcome: LocalAccessOutcome;
    try {
      outcome = await waitWithAbort(request.id, signal);
    } catch (error) {
      asks.remove(owner, request.id);
      throw error;
    }
    if (signal?.aborted) {
      asks.remove(owner, request.id);
      return TURN_STOPPED;
    }
    switch (outcome.outcome) {
      case "allowed":
      case "allowed_once": {
        asks.remove(owner, request.id);
        const retried =
          outcome.outcome === "allowed_once" && onceRetry
            ? await onceRetry(request)
            : await retry();
        if (retried.status === "needs_access") {
          await client.cancel(retried.request.id).catch(() => {});
        }
        return result(retried);
      }
      case "denied":
        asks.remove(owner, request.id);
        return outcome.note ? `denied: ${outcome.note}` : "denied";
      case "expired": {
        const { expires_at: _, ...withoutDeadline } = frame;
        asks.put(owner, { ...withoutDeadline, phase: "expired" });
        setTimeout(() => asks.remove(owner, request.id), ASK_LINGER_MS);
        if (onExpired) onExpired();
        else onAccessTimedOut();
        return "denied: no answer in 60 s";
      }
      case "stopped":
        asks.remove(owner, request.id);
        return TURN_STOPPED;
    }
  }

  async function run(
    call: (preset: string) => Promise<LocalOpResponse>,
    signal?: AbortSignal,
    once?: (preset: string, request: LocalAccessRequest) => Promise<LocalOpResponse>,
    onExpired?: () => ClientToolResult,
  ): Promise<ClientToolResult> {
    if (signal?.aborted) return TURN_STOPPED;
    const preset = presetId();
    try {
      const response = await call(preset);
      if (response.status === "needs_access") {
        return await askAndRetry(
          response.request,
          () => call(preset),
          once ? (request) => once(preset, request) : undefined,
          signal,
          onExpired,
        );
      }
      return result(response);
    } catch (error) {
      return formatError(error);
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
      waitMs: TOOL_WAIT_MS,
      execute: (args, signal) =>
        run(
          (preset) =>
            client.readFile(
              preset,
              stringArg(args, "path"),
              numberArg(args, "offset"),
              numberArg(args, "limit"),
              whyArg(args),
            ),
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
      waitMs: TOOL_WAIT_MS,
      execute: (args, signal) =>
        run(
          (preset) =>
            client.searchFiles(
              preset,
              stringArg(args, "path"),
              stringArg(args, "query"),
              booleanArg(args, "regex"),
              whyArg(args),
            ),
          signal,
        ),
    },
    {
      name: "yui_write_file",
      definition: definition(
        "yui_write_file",
        "Create or overwrite a local UTF-8 text file. Paths are absolute.",
        {
          path: { type: "string", description: "absolute file path" },
          content: { type: "string", description: "the UTF-8 text to write" },
        },
        ["path", "content"],
      ),
      waitMs: TOOL_WAIT_MS,
      execute: async (args, signal) => {
        const checked = requiredStrings(args, ["path", "content"]);
        if (typeof checked === "string") return checked;
        return run(
          (preset) => client.writeFile(preset, checked.path, checked.content, whyArg(args)),
          signal,
        );
      },
    },
    {
      name: "yui_edit_file",
      definition: definition(
        "yui_edit_file",
        "Replace one exact, unique substring in a local UTF-8 text file. Paths are absolute.",
        {
          path: { type: "string", description: "absolute file path" },
          old_string: { type: "string", description: "the exact text to replace" },
          new_string: { type: "string", description: "the text that replaces it" },
        },
        ["path", "old_string", "new_string"],
      ),
      waitMs: TOOL_WAIT_MS,
      execute: async (args, signal) => {
        const checked = requiredStrings(args, ["path", "old_string", "new_string"]);
        if (typeof checked === "string") return checked;
        return run(
          (preset) =>
            client.editFile(
              preset,
              checked.path,
              checked.old_string,
              checked.new_string,
              whyArg(args),
            ),
          signal,
        );
      },
    },
    {
      name: "yui_exec",
      definition: definition(
        "yui_exec",
        "Run a non-interactive shell command in a local folder and return its exit code and output. Unix runs /bin/sh -c, Windows cmd.exe /d /s /c. stdin is empty. Default timeout 30 s, max 60 s.",
        {
          command: { type: "string", description: "the shell command line" },
          cwd: { type: "string", description: "absolute folder to run in" },
          timeout_ms: { type: "integer", description: "1 to 60000; default 30000" },
        },
        ["command", "cwd"],
      ),
      waitMs: EXEC_WAIT_MS,
      execute: async (args, signal) => {
        const checked = requiredStrings(args, ["command", "cwd"]);
        if (typeof checked === "string") return checked;
        if (args.timeout_ms !== undefined && !Number.isInteger(args.timeout_ms)) {
          return "error: timeout_ms must be an integer";
        }
        if (signal?.aborted) return TURN_STOPPED;
        const callId = crypto.randomUUID();
        const onAbort = (): void => {
          void client.cancelExec(callId).catch(() => {});
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        try {
          const out = await run(
            (preset) =>
              client.exec(
                preset,
                callId,
                checked.command,
                checked.cwd,
                numberArg(args, "timeout_ms"),
                whyArg(args),
              ),
            signal,
            (preset, request) =>
              client.exec(
                preset,
                callId,
                checked.command,
                checked.cwd,
                numberArg(args, "timeout_ms"),
                whyArg(args),
                request.id,
              ),
            () => {
              onExecEnded({ kind: "not_run" });
              return "denied: no answer in 60 s";
            },
          );
          if (out === TURN_STOPPED || signal?.aborted) {
            onExecEnded({ kind: "stopped" });
            return TURN_STOPPED;
          }
          if (typeof out === "string") {
            const ended = execEndedFrom(out);
            if (ended) onExecEnded(ended);
          }
          return out;
        } finally {
          signal?.removeEventListener("abort", onAbort);
        }
      },
    },
  ];
}
