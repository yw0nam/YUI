/** The setup prompt an agent preset's template makes for this app's version. */

import type { ChatAgentSetup, ChatProviderPreset } from "../../constants";

export function setupPrompt(
  _preset: ChatProviderPreset & { agent: ChatAgentSetup },
  _o: { version: string; key?: string },
): string {
  return "";
}
