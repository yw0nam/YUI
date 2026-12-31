/** body_action and yui.look: her body as the backend model reaches it. */

import type { AvatarExecutor } from "../../bridge/inbox/avatar-executor";
import type { ClientTool } from "./client-tools";
import { findDisplay, listDisplays, type NamedDisplay } from "./displays";
import type { YuiNamespace } from "./run/namespace";

/** The moves the executor parses, in the words the model reads. */
const BODY_ACTION_DESCRIPTION =
  "Move the character's body. sit_on_window: sit on the top edge of that app's window — the " +
  "frontmost one whose top edge is reachable; needs app, the name the system gives it, such as Code for VS Code. " +
  "peek: peek around the left or right edge of the frontmost window; needs side. " +
  "move_to: move to center or a named corner of the work area; needs spot, and takes monitor to " +
  "move to another display — omit it to stay on the current one. stand: return to the standing " +
  "position; leaves a perch or a peek. The " +
  "result is ok, or one word: not_found (no such window or display; it lists the ones there are), blocked (every candidate window is " +
  "covered), interrupted (the user is holding her), busy (another move runs), unsupported, or " +
  "timeout — the action is still running, and yui.state.read() tells the outcome.";

type Displays = () => Promise<readonly NamedDisplay[]>;

/** `windows: "Code", "Notes"`: the apps she can sit on, each once. */
async function listWindows(executor: AvatarExecutor): Promise<string> {
  const { windows } = await executor.perchTargets();
  const apps = new Set(windows.flatMap(({ app }) => (app ? [`"${app}"`] : [])));
  return `windows: ${[...apps].join(", ") || "none"}`;
}

function createBodyActionTool(
  getExecutor: () => AvatarExecutor | null,
  displays: Displays,
): ClientTool {
  return {
    name: "body_action",
    definition: {
      type: "function",
      function: {
        name: "body_action",
        description: BODY_ACTION_DESCRIPTION,
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              description: "the move to make",
              enum: ["sit_on_window", "peek", "move_to", "stand"],
            },
            app: {
              type: "string",
              description: "for sit_on_window: the app whose window she sits on",
            },
            side: {
              type: "string",
              description: "for peek: which edge of the frontmost window",
              enum: ["left", "right"],
            },
            spot: {
              type: "string",
              description: "for move_to: where on the work area",
              enum: ["center", "top-left", "top-right", "bottom-left", "bottom-right"],
            },
            monitor: {
              type: ["integer", "string"],
              description:
                "for move_to: the display to move to, by index or a part of its name; omit to stay on the current one",
            },
          },
          additionalProperties: false,
          required: ["action"],
        },
      },
    },
    execute: async (args) => {
      const executor = getExecutor();
      if (executor === null) return "unsupported";
      const command = { ...args };
      if (args.action === "move_to" && args.monitor !== undefined && args.monitor !== null) {
        const known = await displays();
        const monitor = findDisplay(args.monitor, known);
        if (monitor === null) return `not_found; ${listDisplays(known)}`;
        command.monitor = monitor;
      }
      const result = await executor.command(command);
      if ("error" in result) return `error: ${result.error}`;
      if (result.ok) return "ok";
      return args.action === "sit_on_window" && result.reason === "not_found"
        ? `not_found; ${await listWindows(executor)}`
        : result.reason;
    },
    waitMs: 15000,
    timeoutResult: () => "timeout",
    failed: (result) => result !== "ok",
    panel: "none",
  };
}

/** The avatar tools, in declaration order, over a late-bound executor getter. */
export function createAvatarTools(
  getExecutor: () => AvatarExecutor | null,
  displays: Displays,
): ClientTool[] {
  return [createBodyActionTool(getExecutor, displays)];
}

/** The look block as help() prints it; read through createLookApi's declaration. */
const LOOK_DECLARATION = `  look: {
    /** Windows she can sit on and the sides of the frontmost window she can peek from. */
    perch_targets(): Promise<{ windows: { app: string | null; title: string | null; rect: { x: number; y: number; width: number; height: number } }[]; edges: ("left" | "right")[] } | "error: unsupported">;
  };`;

/** yui.look: her body and perch targets, reached through the run sandbox. */
export function createLookApi(getExecutor: () => AvatarExecutor | null): YuiNamespace {
  // An executor read that fails is a value: only a wrong argument throws.
  const read = async (query: (executor: AvatarExecutor) => Promise<unknown>): Promise<unknown> => {
    const executor = getExecutor();
    if (executor === null) return "error: unsupported";
    try {
      return await query(executor);
    } catch (error) {
      return `error: ${error instanceof Error ? error.message : String(error)}`;
    }
  };
  return {
    methods: {
      perch_targets: () => read((executor) => executor.perchTargets()),
    },
    declaration: LOOK_DECLARATION,
  };
}
