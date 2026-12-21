/** Client tool definition stub for show_artifact. */

import type { ClientTool } from "../../../io/chat/tools/client-tools";
import type { ShowArtifactInput } from "./artifact-types";

export function createShowArtifactTool(_deps: {
  show(input: ShowArtifactInput): Promise<{ id: string; updated: boolean } | { error: string }>;
}): ClientTool {
  return {
    name: "show_artifact",
    definition: {
      type: "function",
      function: {
        name: "show_artifact",
        description: "Show a read-only artifact beside the character.",
        parameters: { type: "object", properties: {}, additionalProperties: false },
      },
    },
    waitMs: 0,
    execute: async () => "error: unimplemented",
  };
}
