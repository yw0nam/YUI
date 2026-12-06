import type { ChatTransport } from "./endpoints-settings";

// Chat provider presets (Connection tab, chat section) — selecting one autofills chat_base_url with the
// provider's OpenAI-compatible path, the chat_model, the chat protocol, or a combination. Brand names
// are display-as-is, never localized. "custom" is the no-autofill entry the dropdown falls back to when
// nothing matches.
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
  /** Autofilled chat_base_url. Absent where the address is the user's own deployment. */
  url?: string;
  /** Autofilled chat_model. Absent where the user picks the model. */
  model?: string;
  /** Protocol the provider speaks. Absent where the provider speaks the current one. */
  chatApi?: ChatTransport;
  /** Present for an agent the Connection page connects. */
  agent?: ChatAgentSocket;
}
/** The chat provider preset Quick start connects. */
export const GEMINI_PRESET = {
  id: "gemini",
  name: "Google Gemini",
  url: "https://generativelanguage.googleapis.com/v1beta/openai",
  model: "models/gemini-3.5-flash-lite",
} satisfies ChatProviderPreset;
export const CHAT_PROVIDER_PRESETS: readonly ChatProviderPreset[] = [
  { id: "openai", name: "OpenAI", url: "https://api.openai.com/v1" },
  { id: "ollama", name: "Ollama", url: "http://localhost:11434/v1" },
  { id: "lmstudio", name: "LM Studio", url: "http://localhost:1234/v1" },
  { id: "groq", name: "Groq", url: "https://api.groq.com/openai/v1" },
  GEMINI_PRESET,
  {
    id: "openclaw",
    name: "OpenClaw",
    chatApi: "push",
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
    chatApi: "push",
    agent: {
      url: "http://127.0.0.1:8646",
      skillPath: "integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md",
      installUrl: "https://hermes-agent.nousresearch.com/docs/getting-started/installation",
      keyCommand: "hermes config get --raw platforms.yui.extra.key",
      prompt:
        "Connect my Hermes Agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at {skill}, run every check in it, and finish by telling me what to do in YUI. Use port {port}.",
    },
  },
];

export type AgentPreset = ChatProviderPreset & { agent: ChatAgentSocket };

/** The presets the Connection page offers as agents, in table order. */
export const AGENT_PRESETS = CHAT_PROVIDER_PRESETS.filter(
  (p): p is AgentPreset => p.agent !== undefined,
);

/** A preset's address: its agent's socket, else the address it autofills. */
export const agentUrl = (preset: ChatProviderPreset): string =>
  preset.agent?.url ?? preset.url ?? "";

/** The port an address names, or undefined where it is not a URL. */
const portOf = (url: string): string | undefined => {
  try {
    return new URL(url).port;
  } catch {
    return undefined;
  }
};

/**
 * The preset a chat protocol and address are: on push the agent preset whose socket is on that
 * address's port; off push both must match where the preset names both, the protocol alone where it
 * names only that, and the address where it names only that.
 */
export function chatPresetOf(api: string, url: string): ChatProviderPreset | undefined {
  if (api === "push") {
    const port = portOf(url);
    return port === undefined
      ? undefined
      : AGENT_PRESETS.find((p) => p.chatApi === "push" && portOf(agentUrl(p)) === port);
  }
  return CHAT_PROVIDER_PRESETS.find((p) =>
    p.chatApi !== undefined && p.url !== undefined
      ? p.chatApi === api && p.url === url
      : p.chatApi !== undefined
        ? p.chatApi === api
        : p.url === url,
  );
}
