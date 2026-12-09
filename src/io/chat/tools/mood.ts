/** set_mood: sets this character's lasting Mood, or clears it. */

import type { MoodStore } from "../../../settings/mood/mood-store";
import type { ClientTool } from "./client-tools";

export function createSetMoodTool(_deps: {
  store: Pick<MoodStore, "set" | "clear">;
  enabled?: () => boolean;
  now?: () => number;
}): ClientTool {
  return {
    name: "set_mood",
    definition: {
      type: "function" as const,
      function: {
        name: "set_mood",
        description: "",
        parameters: {
          type: "object" as const,
          properties: {},
          additionalProperties: false as const,
        },
      },
    },
    waitMs: 2000,
    execute: async () => "",
  };
}
