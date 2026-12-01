# OpenClaw integration

[OpenClaw](https://docs.openclaw.ai) is one optional backend for YUI. The OpenClaw channel plugin, [`openclaw-yui`](channel/README.md), serves the push transport: the app connects to a loopback WebSocket, and the plugin runs each chat as an OpenClaw session. Tested with OpenClaw 2026.11.12.

## Protocol

The plugin speaks the [push transport](../../docs/reference/push-transport.md) on port 8647 at `/ws`. Each YUI chat has its own OpenClaw session. The app sends no persona card on push, so the agent supplies the persona.

## Setup

The shortest path is the app's **Connection** page: pick **OpenClaw**, choose **Copy prompt**, and give the prompt to an agent with a shell on the gateway's computer. The prompt names the setup skill, [skills/yui-openclaw-setup/SKILL.md](skills/yui-openclaw-setup/SKILL.md), at the app's version. The skill installs the plugin from npm, provisions the key, and checks the socket.

The user restarts the gateway, and runs `openclaw config get channels.yui.key` in their own terminal to print the key. They paste the printed key into YUI. The agent does not restart the gateway and never prints the key.

## What works

- Turns: a user turn goes to the chat's OpenClaw session, and the reply comes back as push frames.
- Client tools on a YUI chat's run: `generate_express`, `rate_relation`, `address_character`, `yui_run` and `body_action`. Runs in other channels do not see them.
- Replies the agent starts on its own, such as a cron announcement sent to a `yui:<chat_id>` target, and sub-agent completions, reach the chat as backend-started speech.
- `delegations` and `tool_status` frames for a turn that starts a sub-agent or calls a tool.

## What does not work

- **The Codex runtime.** A model on OpenClaw's Codex runtime (a ChatGPT or Codex subscription) answers through its `message` tool. The reply arrives whole, once, and sentence streaming does not occur on that runtime. Measured 2026-12-01 with `gpt-6.1-terra`.

## Security and cost

- The socket key lets a client send turns into the agent. Keep the socket on loopback. The plugin refuses to serve any other host without a key.
- The cost of a turn on the push route was not measured.

## Pointers

- The OpenClaw channel plugin: [channel/README.md](channel/README.md)
- The plugin's architecture map: [channel/docs/map.js](channel/docs/map.js)
- What each chat transport carries: [docs/reference/push-transport.md](../../docs/reference/push-transport.md)
