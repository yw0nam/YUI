/** yui_look_screen: a screenshot of a display, declared as its own client tool. */

import { type ClientTool, TURN_STOPPED } from "./client-tools";
import { findDisplay, listDisplays, type NamedDisplay } from "./displays";
import { queryScreen, type ScreenQueryPorts } from "./screen-query";

const DESCRIPTION =
  "Look at the user's screen: a screenshot of the display she is on, or of another. " +
  "Returns its text and image. While screen requests are off, the call asks the user to turn them on, " +
  "so look then only when they asked you to.";

/** What the Settings request for screen requests answers; undefined when it could not be raised. */
export type AllowScreen = (
  why: string | undefined,
  signal: AbortSignal,
) => Promise<string | undefined>;

/** The refusal a Settings answer stands for, or null when the user allowed it. */
function refusalOf(answer: string | undefined): string | null {
  if (answer === undefined) return "error: screen capture is off";
  if (answer === "ok" || answer.startsWith("ok: ")) return null;
  return answer === "no answer" ? "denied: no answer in 60 s" : answer;
}

export function createLookScreenTool(
  screen: ScreenQueryPorts,
  deps: { displays(): Promise<readonly NamedDisplay[]>; allow: AllowScreen },
): ClientTool {
  return {
    name: "yui_look_screen",
    definition: {
      type: "function",
      function: {
        name: "yui_look_screen",
        description: DESCRIPTION,
        parameters: {
          type: "object",
          properties: {
            monitor: {
              type: ["integer", "string"],
              description:
                "the display to capture, by index or a part of its name; omit to capture the one she is on",
            },
            why: {
              type: "string",
              description: "why this call is made, shown when the user is asked for access",
            },
          },
          additionalProperties: false,
        },
      },
    },
    execute: async (args, signal = new AbortController().signal) => {
      let monitor: number | undefined;
      if (args.monitor !== undefined && args.monitor !== null) {
        const displays = await deps.displays();
        const found = findDisplay(args.monitor, displays);
        if (found === null) return `error: no such display; ${listDisplays(displays)}`;
        monitor = found;
      }
      if (!screen.allowRequests()) {
        const why = typeof args.why === "string" && args.why !== "" ? args.why : undefined;
        const refusal = refusalOf(await deps.allow(why, signal));
        if (signal.aborted) return TURN_STOPPED;
        if (refusal !== null) return refusal;
      }
      return queryScreen(screen, monitor);
    },
    // The 60 s Ask card, then 15 s for the capture.
    waitMs: 75_000,
    failed: (result) => typeof result === "string" && result.startsWith("error:"),
    panel: "none",
  };
}
