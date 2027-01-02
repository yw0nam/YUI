/** yui_look_screen: a screenshot of a display or the focused window, declared as its own client tool. */

import { type ClientTool, TURN_STOPPED } from "./client-tools";
import { findDisplay, listDisplays, type NamedDisplay } from "./displays";
import { queryScreen, type ScreenQueryPorts } from "./screen-query";

const DESCRIPTION =
  "Look at the user's screen: capture a display or the focused window. " +
  'Reads the display she is on, another display, or the focused window when source is "front_window", ' +
  "and returns its text and image. While screen requests are off, the call asks the user to turn them on, " +
  "so look then only when they asked you to.";

/** What the Settings request for screen requests answers; undefined when it could not be raised. */
export type AllowScreen = (
  why: string | undefined,
  signal: AbortSignal,
) => Promise<string | undefined>;

/** The refusal a Settings answer stands for, or null when it holds none. */
function refusalOf(answer: string | undefined): string | null {
  if (answer === undefined || answer === "ok" || answer.startsWith("ok: ")) return null;
  return answer === "no answer" ? "denied: no answer in 60 s" : answer;
}

export function createLookScreenTool(
  screen: ScreenQueryPorts,
  deps: {
    displays(): Promise<readonly NamedDisplay[]>;
    /** Whether the OS denies the capture, so asking the user for the setting would not help. */
    recordingDenied(): Promise<boolean>;
    allow: AllowScreen;
  },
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
            source: {
              type: "string",
              enum: ["front_window", "monitor"],
              description:
                'what to capture: "front_window" for the focused window, or "monitor" (default) for a display',
            },
            monitor: {
              type: ["integer", "string"],
              description:
                "the display to capture, by index or a part of its name; omit to capture the one she is on",
            },
            why: {
              type: "string",
              description:
                "her spoken line when the card opens (also shown on it): one sentence in her voice and the user's language",
            },
          },
          additionalProperties: false,
        },
      },
    },
    execute: async (args, signal = new AbortController().signal) => {
      const rawSource = args.source ?? undefined;
      if (rawSource !== undefined && rawSource !== "front_window" && rawSource !== "monitor") {
        return "error: invalid field source";
      }
      const source = rawSource ?? "monitor";
      const named = args.monitor ?? undefined;
      if (source === "front_window" && named !== undefined) {
        return "error: monitor cannot be used with front_window";
      }
      let monitor: number | undefined;
      /** Finds the named display; the refusal when there is none. */
      const locate = async (): Promise<string | null> => {
        if (source === "front_window" || named === undefined) return null;
        const displays = await deps.displays();
        monitor = findDisplay(named, displays) ?? undefined;
        return monitor === undefined ? `error: no such display; ${listDisplays(displays)}` : null;
      };
      const missing = await locate();
      if (missing !== null) return missing;
      let note = "";
      if (!screen.allowRequests()) {
        if (await deps.recordingDenied()) return "error: screen recording permission is off";
        const why = typeof args.why === "string" && args.why !== "" ? args.why : undefined;
        const answer = await deps.allow(why, signal);
        if (signal.aborted) return TURN_STOPPED;
        const refusal = refusalOf(answer);
        if (refusal !== null) return refusal;
        note = answer?.startsWith("ok: ") ? `; the user's note: ${answer.slice(4)}` : "";
        // The displays may have changed while the card was open.
        const gone = await locate();
        if (gone !== null) return gone;
      }
      if (signal.aborted) return TURN_STOPPED;
      const result = await queryScreen(screen, monitor, source);
      return typeof result === "string" ? result : { ...result, text: `${result.text}${note}` };
    },
    // The 60 s Ask card, then 15 s for the capture.
    waitMs: 75_000,
    failed: (result) => typeof result === "string" && result.startsWith("error:"),
    panel: "none",
  };
}
