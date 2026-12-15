import { type ChatApi, isWebSocketApi } from "../../contract";

// Agent presets (Connection tab): selecting one fills the socket address and the WebSocket protocol.
// Brand names are display-as-is, never localized. "custom" is the no-autofill entry the dropdown
// falls back to when nothing matches.
export const CHAT_PRESET_CUSTOM = "custom";

/** An agent's socket connection: where it listens, and how the page sets it up. */
interface ChatAgentSocket {
  /** The agent's socket address. */
  url: string;
  /** The setup skill's path in the repository, at the app's version tag. */
  skillPath: string;
  installUrl: string;
  /** The setup prompt, in English for the agent: `{skill}`, `{tag}` and `{port}` are filled in. */
  prompt: string;
  /** The shell command that prints the gateway's key. */
  keyCommand?: string;
}

export interface ChatProviderPreset {
  id: string;
  name: string;
  /** Protocol the provider speaks. Absent where the provider speaks the current one. */
  chatApi?: ChatApi;
  /** Present for an agent the Connection page connects. */
  agent?: ChatAgentSocket;
}

export type AgentPreset = ChatProviderPreset & { agent: ChatAgentSocket };

export const AGENT_PRESETS: readonly AgentPreset[] = [
  {
    id: "openclaw",
    name: "OpenClaw",
    chatApi: "websocket",
    agent: {
      url: "http://127.0.0.1:18647",
      skillPath: "integrations/openclaw/skills/yui-openclaw-setup/SKILL.md",
      installUrl: "https://docs.openclaw.ai/install",
      keyCommand: "openclaw config get channels.yui.key",
      prompt:
        "Connect my OpenClaw agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at {skill}, run every check in it, and finish by telling me what to do in YUI. Use port {port}.",
    },
  },
  {
    id: "hermes",
    name: "Hermes Agent",
    chatApi: "websocket",
    agent: {
      url: "http://127.0.0.1:8646",
      skillPath: "integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md",
      installUrl: "https://hermes-agent.nousresearch.com/docs/getting-started/installation",
      keyCommand: "hermes yui key",
      prompt:
        "Connect my Hermes Agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at {skill}, run every check in it, and finish by telling me what to do in YUI. Use port {port}.",
    },
  },
];

/** A preset's address: its agent's socket. */
export const agentUrl = (preset: AgentPreset): string => preset.agent.url;

/** The port an address names, or undefined where it is not a URL. */
const portOf = (url: string): string | undefined => {
  try {
    return new URL(url).port;
  } catch {
    return undefined;
  }
};

/** The preset an address is on the WebSocket protocol: the agent preset whose socket is on that address's port. */
export function chatPresetOf(
  api: ChatApi | undefined,
  url: string,
): ChatProviderPreset | undefined {
  if (!isWebSocketApi(api)) return undefined;
  const port = portOf(url);
  return port === undefined
    ? undefined
    : AGENT_PRESETS.find((p) => isWebSocketApi(p.chatApi) && portOf(p.agent.url) === port);
}
