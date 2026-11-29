/** The setup skill's two addresses at this app's version, and the prompt an agent preset's template makes. */

import { type AgentPreset, agentUrl } from "../../constants";

const REPO = "yw0nam/YUI";

/** The skill's raw file, which an agent fetches. */
export const skillFileUrl = (agent: AgentPreset, version: string): string =>
  `https://raw.githubusercontent.com/${REPO}/v${version}/${agent.agent.skillPath}`;

/** The skill's rendered page, which "Read the steps" opens. */
export const skillPageUrl = (agent: AgentPreset, version: string): string =>
  `https://github.com/${REPO}/blob/v${version}/${agent.agent.skillPath}`;

// A URL's port, its scheme's default where it names none.
function portOf(url: string): string {
  const u = new URL(url);
  return u.port || (u.protocol === "https:" ? "443" : "80");
}

/** `url` is the address the agent serves on, the preset's where none is given. */
export function setupPrompt(
  agent: AgentPreset,
  o: { version: string; key?: string; url?: string },
): string {
  const fills: Record<string, string> = {
    skill: skillFileUrl(agent, o.version),
    tag: `v${o.version}`,
    port: portOf(o.url ?? agentUrl(agent)),
    key: o.key ?? "",
  };
  return agent.agent.prompt.replace(/\{(skill|tag|port|key)\}/g, (_, name: string) => fills[name]!);
}

/** Copy for your agent: the symptom a socket that never opened is, and where the skill looks it up. */
export function slowReport(agent: AgentPreset, version: string, url: string): string {
  return `YUI has not connected to the agent's socket on port ${portOf(url)} for a minute. Look up this symptom in the setup skill at ${skillFileUrl(agent, version)}.`;
}
