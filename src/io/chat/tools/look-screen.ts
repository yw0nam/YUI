/** yui_look_screen: a screenshot of a display, declared as its own client tool. */

import type { ClientTool } from "./client-tools";
import { queryScreen, type ScreenQueryPorts } from "./screen-query";

const DESCRIPTION =
  "Look at the user's screen: a screenshot of the display she is on, or of display monitor " +
  "(yui.info.read().monitors). Needs privacy.screen_requests. Returns the screenshot's text and image.";

export function createLookScreenTool(screen: ScreenQueryPorts): ClientTool {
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
              type: "integer",
              minimum: 0,
              description: "the display to capture; omit to capture the one she is on",
            },
          },
          additionalProperties: false,
        },
      },
    },
    execute: async (args) => {
      const monitor = args.monitor ?? undefined;
      if (
        monitor !== undefined &&
        (typeof monitor !== "number" || !Number.isInteger(monitor) || monitor < 0)
      ) {
        return "error: yui_look_screen: monitor must be an integer";
      }
      return queryScreen(screen, monitor);
    },
    waitMs: 15_000,
    failed: (result) => typeof result === "string" && result.startsWith("error:"),
    panel: "none",
  };
}
