# OpenClaw integration

[OpenClaw](https://docs.openclaw.ai) is one optional backend for YUI. YUI talks to its gateway's OpenAI-compatible HTTP endpoints. Tested with OpenClaw 2026.11.12 (one release, one local model and one Codex-subscription model).

## Protocol

**Responses mode is recommended.** The gateway keeps the conversation and chains turns by `previous_response_id`.

Chat Completions also works. The client then sends the transcript each turn.

## Setup

The shortest path is the app's **Connection** page: pick **OpenClaw**, choose **Copy prompt**, and give the prompt to an agent with a shell on the gateway's computer. The prompt names the setup skill, [skills/yui-openclaw-setup/SKILL.md](skills/yui-openclaw-setup/SKILL.md), at the app's version, and the agent follows it on the agent's side.

The user runs `openclaw gateway auth-token --show` in their own terminal and pastes the printed token into YUI. The agent never holds the token and never restarts the gateway: the skill's checks that need the token, and any restart, are the user's in their own terminal.

## What works

Chat and `generate_express` cues, with the three settings the setup skill applies: the Responses endpoint on, Tool Search in `directory` mode, and Code Mode off for the agent. With them, the gateway hands the app's tools to its model in one model call and returns the calls to the client. A tool allowlist must name the app's tools, or the model loses them.

## What does not work

- **The Codex runtime.** A model on OpenClaw's Codex runtime (a ChatGPT or Codex subscription) does not receive the app's tools. The character replies but never changes expression. Measured once, with `gpt-6-luna`. The Claude CLI backend was read in code and not run: its runner never reads the tools a client declares, so the same is expected there.
- **Agent-started speech.** Two routes exist. The cron webhook was measured: OpenClaw's cron webhook posts a body that YUI's `POST /signals` does not accept unchanged, so it needs a translation step. Or the agent posts the signal itself from its shell, as the `yui-wake-character` skill teaches.
- Features that need the push protocol: backend-started turns, Ask cards, backend commands, delegations, push `reasoning` frames, and the desire system. OpenClaw has no channel that speaks the push frames.

## Security and cost

- The gateway token grants operator access to the agent, including its shell and computer tools. Keep the gateway on loopback.
- Each turn sends OpenClaw's system prompt and the tool list. A plain reply took one model call of about 7,300 input tokens (Gemma-4-26B-A4B-FP8 on a LAN router, minimal tool profile). With Tool Search at its default, a turn took 3 to 5 model calls and 24,000 to 41,000 input tokens. A normal install with its own tools was not measured.

## Pointers

- Protocol-level chat wiring: [docs/agent-guide/backend-integration.md](../../docs/agent-guide/backend-integration.md)
- What each chat transport carries: [docs/reference/push-transport.md](../../docs/reference/push-transport.md)
