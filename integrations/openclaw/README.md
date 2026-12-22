# OpenClaw integration

[OpenClaw](https://docs.openclaw.ai) is one optional backend for YUI. The OpenClaw channel plugin, [`openclaw-yui`](channel/README.md), serves the WebSocket transport: the app connects to a loopback WebSocket, and the plugin runs each chat as an OpenClaw session. Tested with OpenClaw 2026.11.12.

## Protocol

The OpenClaw channel plugin speaks the [WebSocket transport](../../docs/reference/websocket-transport.md). Its default socket is port 18647 at `/ws` (`channel/src/channel/account.ts:6`). Each YUI chat has its own OpenClaw session. The app sends no persona card on WebSocket, so the agent supplies the persona. The channel adds YUI's speaking rules to the agent turns whose replies OpenClaw delivers to a YUI chat: replies, heartbeats, and cron and subagent announces. The rules ask for plain spoken words, one `generate_express` call per reply when the tool is there, and long work handed to a subagent (`channel/src/channel/speaking-rules.ts`, through OpenClaw's `agentPrompt.inboundFormattingHints`). A `message` tool send from another channel's turn does not get them.

## Setup

The shortest path is the app's **Connection** page: pick **OpenClaw**, choose **Copy prompt**, and give the prompt to an agent with a shell on the gateway's computer. The prompt names the setup skill, [skills/yui-openclaw-setup/SKILL.md](skills/yui-openclaw-setup/SKILL.md), at the app's version. The skill installs the channel plugin from npm, provisions the key, and checks the socket. Before it installs, the agent tells you what it will install and asks you to confirm.

After the gateway restarts, run `openclaw config get channels.yui.key` in your own terminal, copy the key it prints, and paste it into YUI in the row the Connection page shows. The agent never prints the key into the chat.

## Profile setup

- Persona: [build an agent profile](../../skills/yui-profile-build/SKILL.md) from a character card, then follow [Place an agent profile on OpenClaw](persona/place.md) to put `SOUL.md`, the character's tastes skill and the shared YUI skills on an OpenClaw agent.

## What works

- Turns: a user turn goes to the chat's OpenClaw session, and the reply comes back as WebSocket frames.
- Client tools on a YUI chat's run: `generate_express`, `rate_relation`, `set_mood`, `address_character`, `show_artifact`, `yui_look_screen`, `yui_read_file`, `yui_search_files`, `yui_write_file`, `yui_edit_file`, `yui_exec`, `yui_run` and `body_action`. Runs in other channels do not see them (`clientTools` in `registerClientTools`, `channel/src/tools/register.ts`).
- Replies the agent starts on its own reach the chat as backend-started speech. A cron announcement sent to a `yui:<chat_id>` target and a sub-agent completion were both measured on the Codex runtime (2026-12-01, `gpt-6.1-terra`): each arrived as a `render` under an `openclaw-<ms>-<n>` turn id, and the sub-agent completion carried the child's result.
- An OpenClaw automation or cron job that targets `--channel yui --to yui:<chat_id>` delivers its text straight to that chat over WebSocket, which is how [yui-routine](../../skills/yui-routine/SKILL.md) check-ins arrive. For a reminder the user asked for, the announced text starts with `[TIME_SENSITIVE]` ([what the mark does](../../docs/reference/websocket-transport.md#reminders-the-user-asked-for)). A script that should wait quietly in YUI's buffers during Rest or Focus posts to `POST /signals` instead ([signals-ingress.md](../../docs/reference/signals-ingress.md)).
- `delegations` and `tool_status` frames for a turn that starts a sub-agent or calls a tool.
- Asks: however an agent's `ask_user` question reaches the channel — as an outbound payload or the
  turn's own delivery — the plugin sends it as one `ask` frame, resolves the record with the first
  valid `answer` frame, and sends `ask_end` when the question ends without this client's answer
  (`channel/src/asks/`). A chat whose `hello` does not accept `ask` gets the question as text.
  Measured on the Codex runtime (2026-12-04, `gpt-6.1-terra`, OpenClaw 2026.11.12): the question
  arrived as one `ask` frame through the turn's own delivery, and as an outbound payload on a turn
  the agent had queued behind a running one; an `answer` naming a choice resolved it and the reply
  named the pick; Stop during the open Ask sent `turn_end` then `ask_end`; a chat that did not
  accept `ask` got the question as a `render`.

## Approvals

An OpenClaw exec or plugin approval aimed at a YUI chat opens as one Ask in that chat instead of core's `Reply with: /approve <id> …` text: one question, one choice per decision the SDK view offers (`Allow Once`, `Always Allow`, `Deny`), and `ask_end` when it is resolved on another surface or expires. A chat whose `hello` does not accept `ask` keeps the text fallback.

The answer authority is the chat the Ask went to. Any client holding the account key can answer for that chat. An `answer` from another chat names no open Ask and is ignored. The decision resolves through the Gateway's approval service with `channel: "yui"`, the account and the chat as the reviewer. OpenClaw gives the channel the request of a plugin approval but not of an exec approval, so an exec reviewer check passes for any chat that holds an open exec Ask on the account. A Gateway client with the `operator.approvals` scope can therefore record that chat as the reviewer of another exec approval for the account; it gains no power it lacks, since that scope resolves any approval directly.

`/approve` text is display-only on YUI. The client sends frames, not commands, so an approval line typed into the app is an ordinary turn and decides nothing.

## What does not work

- **The Codex runtime.** A model on OpenClaw's Codex runtime (a ChatGPT or Codex subscription) answers through its `message` tool. The reply arrives whole, once, and sentence streaming does not occur on that runtime. Measured 2026-12-01 with `gpt-6.1-terra`.

## Security and cost

- The socket key lets a client send turns into the agent. Keep the socket on loopback. The channel plugin refuses to serve without a key (`channel/src/channel/account.ts:42-45`).
- The cost of a turn on the WebSocket route was not measured.

## Pointers

- The OpenClaw channel plugin: [channel/README.md](channel/README.md)
- The channel plugin's architecture map: [channel/docs/map.js](channel/docs/map.js)
- What each chat transport carries: [docs/reference/websocket-transport.md](../../docs/reference/websocket-transport.md)
