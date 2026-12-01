---
name: yui-openclaw-setup
description: "Install, configure or repair the OpenClaw channel plugin (openclaw-yui) that connects an OpenClaw agent to the YUI desktop app over its push socket, from a YUI release tag. Triggers on a first setup of YUI with OpenClaw, a client that cannot connect to port 8647, a socket closing with 4401, a reply spoken with no expression, or a turn that draws no client tools."
license: PolyForm-Noncommercial-1.0.0
---

# YUI on OpenClaw

This skill installs the OpenClaw channel plugin on the computer where the OpenClaw gateway runs. The plugin serves the WebSocket that the YUI desktop app connects to. It needs OpenClaw 2026.11.12 or later and no git checkout.

Run the steps in order. Each ends with a **Check**. When a check fails, stop, report the output, and find the row in the symptom table at the end.

## Conventions

- From the user's prompt, take the release tag in the skill's URL (such as `v0.7.0`). The plugin version is that tag without the `v`: `0.7.0`. Replace `<version>` in every command with it.
- The key belongs to the gateway and the user. Never print it. Decide from the words a block prints and from its exit status.
- Steps marked **User** run in the user's own terminal, and the agent does not run them.

## 0. Find the OpenClaw version

```bash
openclaw --version
```

**Check:** the version is 2026.11.12 or later. This skill was checked on 2026.11.12. On a later version, tell the user it has not been checked there.

## 1. Install the plugin

```bash
openclaw plugins install npm:openclaw-yui@<version> --accept-capabilities
openclaw plugins list
```

`--accept-capabilities` accepts the capabilities the plugin declares. The install fetches the npm package. If npm reports that the package or that version is not found, the release has not published it: report the error text and stop.

**Check:** the install exits 0, and the list shows a `yui` plugin.

## 2. Set the port and provision the key

The plugin listens on port 8647 by default. Set it explicitly:

```bash
openclaw config set channels.yui.port 8647 --strict-json
```

Check whether a key is already set. The block never echoes the value:

```bash
msg=$(openclaw config get channels.yui.key 2>&1); st=$?
case $st:$msg in
  0:*) echo "key present" ;;
  *:*unset*) echo "key absent" ;;
  *) echo "config get exited $st" ;;
esac
unset msg
```

`key present`: keep it. The key is already the user's, and nothing is written. `key absent`: create one. Any other line: stop and report the exit status.

When the key is absent, create it. The write happens only if the key is still absent, and the output is discarded:

```bash
key="yui-$(openssl rand -hex 16)" && [ ${#key} -eq 36 ] && openclaw config set channels.yui.key "$key" --expect-current-absent >/dev/null 2>&1; echo "exit $?"; unset key
```

`exit 0`: the key is written. Any other exit status: stop and report it.

**Check:** `channels.yui.port` is 8647, and the key block printed `key present` or `exit 0`.

## 3. Let the YUI session use its tools

The app's tools are the plugin's client tools, and the session also needs the sessions tools to reach other chats. These names go in `tools.alsoAllow`, which adds to the active tool profile (documented in `tools/lobster.md`, `alsoAllow`). `tools.allow` does not widen the `minimal` profile, and config validation rejects `allow` and `alsoAllow` in the same scope (measured). So first check that `tools.allow` is unset:

```bash
openclaw config get tools.allow
```

If it prints a list, stop. Show the user the list and ask them to decide. Do not set `alsoAllow` beside it.

Otherwise set the names:

```bash
openclaw config set tools.alsoAllow '["sessions_search","sessions_history","generate_express","rate_relation","address_character","yui_run","body_action"]'
openclaw config get tools.alsoAllow
```

**Check:** the last `get` prints the seven names.

## 4. User: restart the gateway

The plugin loads only when the gateway starts. The restart belongs to the user, in their own terminal. Do not run `openclaw gateway restart` or `openclaw gateway run` yourself.

First note the local time: `date "+%Y-%m-%d %H:%M:%S"`. Then ask the user to restart the gateway with `openclaw gateway restart`, or, if they run it in the foreground, to stop it and start it again with `openclaw gateway run`. Wait until the user says the restart is done.

## 5. Find the log line written after the restart

On start, the plugin logs one line. The gateway writes its file log under its state folder, by default `~/.openclaw/logs/openclaw-YYYY-MM-DD.log`, one JSON object per line (logging documented in `logging.md`). Search it for the text below. Use only lines stamped after the time you noted in step 4:

```bash
grep -F "yui: accepting clients on ws://127.0.0.1:8647/ws" ~/.openclaw/logs/openclaw-*.log | tail -n 3
```

**Check:** a line with `yui: accepting clients on ws://127.0.0.1:8647/ws`, written after the restart. A listening port proves nothing, because another program can hold it. This line is the proof.

## 6. In YUI

Ask the user to open YUI: right-click the character, choose **Settings**, open **Connection**, and pick **OpenClaw** under "Which agent?". The page shows the socket path, port 8647, and the command that prints the key:

```bash
openclaw config get channels.yui.key
```

The user runs that command in their own terminal, pastes the key it prints into YUI under "Paste the gateway key", and chooses **Connect**. The user reports what YUI shows.

**Check:** YUI shows connected. If it refuses the key, go to the symptom table. Do not ask the user to paste the key into the chat.

## 7. The final check

Ask the user to send one message to the character and tell you whether it replied. A reply means the turn reached OpenClaw and came back over the socket.

**Check:** the user reports the reply.

## Hand back to the user

Say this to the user, in your words:

- "OpenClaw is set up for YUI on port 8647, and the app is connected."
- If the agent's model runs on OpenClaw's Codex runtime: "On this runtime the reply arrives whole, through the agent's message tool, not sentence by sentence."
- If YUI still says it is waiting after a minute: "The gateway was not restarted, or the plugin is not installed. Tell me, and I will check."

## Symptoms

| What you see | Cause | Fix |
| --- | --- | --- |
| The install reports that the package or version is not found | The release has not published `openclaw-yui` at this version | Report the error text. The fix is not verified here |
| YUI keeps saying it is waiting | The gateway was not restarted, or the plugin is not installed | Step 4, then step 1's list |
| The log holds `yui: could not listen on 127.0.0.1:<port>` | Another program holds the port | Do not stop it. Find it with `lsof -nP -iTCP:<port> -sTCP:LISTEN`, tell the user what holds it, and offer another port: `openclaw config set channels.yui.port <n> --strict-json`. The user sets the same port in YUI under **Set it by hand**. Then steps 4 and 5 |
| The log holds `yui: refusing to serve <host> without channels.yui.key` | The host is not loopback and no key is set | Set `channels.yui.host` to `127.0.0.1` or provision a key (step 2), then steps 4 and 5 |
| The log holds `yui: refused a hello for chat`, and the socket closes with `4401` | The key pasted in YUI differs from the gateway's | The user runs the step 6 command again and pastes the key it prints. Nothing changes on the gateway |
| The character replies, but no expression changes, and no client tool runs | The app's tools are missing from `tools.alsoAllow`, or `tools.allow` is set | Step 3 |
| The plugin is missing from `plugins list`, or the gateway log shows a load error | The plugin failed to install or load | Report the error text from the gateway log. The fix is not verified |
