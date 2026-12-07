/** yui_look_screen: a screenshot of a display, declared as its own client tool. */

import type { ClientTool } from "./client-tools";
import type { ScreenQueryPorts } from "./screen-query";

export function createLookScreenTool(_screen: ScreenQueryPorts): ClientTool {
  return {
    name: "yui_look_screen",
    definition: {
      type: "function",
      function: {
        name: "yui_look_screen",
        description: "Look at the user's screen.",
        parameters: { type: "object", properties: {}, additionalProperties: false },
      },
    },
    execute: async () => "error: yui_look_screen: not implemented",
    waitMs: 0,
  };
}