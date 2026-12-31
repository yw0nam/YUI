---
name: yui-openclaw-setup
description: "Install, configure or repair the OpenClaw channel plugin (openclaw-yui) that connects an OpenClaw agent to the YUI desktop app over its WebSocket, from a YUI release tag. Triggers on a first setup of YUI with OpenClaw, a client that cannot connect to the socket port, a socket closing with 4401, a reply spoken with no expression, or a turn that draws no client tools."
license: PolyForm-Noncommercial-1.0.0
---

# YUI on OpenClaw

This skill installs the OpenClaw channel plugin on the computer where the OpenClaw gateway runs. The plugin serves the WebSocket that the YUI desktop app connects to. It needs OpenClaw 2026.11.12 or later and no git checkout.

Run the steps in order. Each ends with a **Check**. When a check fails, stop, report the output, and find the row in the symptom table at the end.

The install, the socket and the client tools were measured on OpenClaw 2026.11.12. On a later OpenClaw version, tell the user it has not been checked there.

## Conventions

- From the user's prompt, take the release tag in the skill's URL (such as `v0.9.0`). The plugin version is that tag without the `v`: `0.9.0`. Replace `<version>` in every command with it.
- The port is the one in the prompt's `Use port <n>.` line. When the prompt names none, the port is `18647`. Replace `<port>` with it.
- The key belongs to the gateway and the user. Never print it into the chat. Decide from the words a block prints and from its exit status.
- Steps marked **User** run in the user's own terminal, and the agent does not run them.
- A **config write** (`openclaw config set …`) goes through your `openclaw` tool. Each one waits for the user's approval: tell the user to approve it ("Allow once"), and wait. The command lines in the skill show what the change is.

## 0. Find the OpenClaw version

```bash
openclaw --version
```

**Check:** the version is 2026.11.12 or later.

## 1. Tell the user what will be installed, then install the plugin

First note the local time, for step 5: `date "+%Y-%m-%d %H:%M:%S"`.

**User.** Tell the user, in your words, that the next step installs `openclaw-yui@<version>` from npm, the package the YUI repository publishes at its release. Ask them to run the line below in their own terminal. OpenClaw treats an npm source that it does not know as arbitrary and needs `--force` for it when the install is not interactive (`cli/plugins/install.md`, the warning at lines 76-82). Running the line is the user's trust decision:

```bash
openclaw plugins install npm:openclaw-yui@<version> --accept-capabilities --force
```

`--accept-capabilities` accepts the capabilities the plugin declares. `--force` also overwrites an existing install of the plugin. If the user reports that npm says the package or that version is not found, the release has not published it: report the error text and stop.

Then list the plugins yourself:

```bash
openclaw plugins list
```

**Check:** the user reports that the install printed `Installed plugin: yui`, and the list shows a `yui` plugin.

## 2. Set the port and provision the key

Keep a port the user already set. Otherwise set the port from the prompt, or `18647`. Read it first:

```bash
openclaw config get channels.yui.port
```

The `set` is a config write:

```bash
openclaw config set channels.yui.port <port>
```

If the first `get` prints a number, skip the `set`. The default is 18647 (`channels.yui` defaults in `openclaw.plugin.json`).

Check whether a key is already set. The block captures the output and never echoes it. `config get` prints the key itself, so only the agent's shell must not show it. An unset path exits 1 with `valid but unset`, which means unset:

```bash
msg=$(openclaw config get channels.yui.key 2>&1); st=$?
case $st:$msg in
  0:*) echo "key present" ;;
  *:*unset*) echo "key absent" ;;
  *) echo "config get exited $st" ;;
esac
unset msg
```

`key present`: keep it, and write nothing. `key absent`: create one. Any other line: stop and report the exit status.

**User.** When the key is absent, ask the user to run the line below in their own terminal and to tell you the `exit …` line it prints. The write happens only if the key is still absent, and the output is discarded:

```bash
key="yui-$(openssl rand -hex 16)" && [ ${#key} -eq 36 ] && openclaw config set channels.yui.key "$key" --expect-current-absent >/dev/null 2>&1; echo "exit $?"; unset key
```

`exit 0`: the key is written. Any other exit status: stop and report it.

**Check:** `channels.yui.port` is set, and the key block printed `key present` or `exit 0`.

## 3. Add the tools the YUI session needs to `tools.alsoAllow`

The plugin's client tools, the sessions tools and `ask_user` go in `tools.alsoAllow`, which adds to the active tool profile (`tools/lobster.md`, `alsoAllow`). `tools.allow` does not widen the `minimal` profile, and config validation rejects `allow` and `alsoAllow` in the same scope (measured).

The names are `sessions_search`, `sessions_history`, `generate_express`, `rate_relation`, `set_mood`, `address_character`, `yui_look_screen`, `show_artifact`, `yui_read_file`, `yui_search_files`, `yui_write_file`, `yui_edit_file`, `yui_exec`, `yui_run`, `body_action` and `ask_user`. `ask_user` is OpenClaw's own question tool, and YUI shows its question as an Ask card. The `minimal` tool profile leaves it out (measured on OpenClaw 2026.11.12).

Check for an allowlist that would take effect. Read `tools.allow` globally, and under the agent in use (`main` unless the user names another) at `agents.entries.<agentId>.tools.allow`:

```bash
openclaw config get tools.allow
openclaw config get agents.entries.<agentId>.tools.allow
```

An unset path exits 1 with `valid but unset`. That means unset. If either prints a list, stop: show the user the list and ask them to decide. Do not add `alsoAllow` beside an allowlist.

Otherwise read the current `tools.alsoAllow`, which may already hold names the user set:

```bash
openclaw config get tools.alsoAllow
```

Add only the missing names to the printed list, keeping the user's own names, and set the result. When the path is unset, the list is the names above. The `set` is a config write:

```bash
openclaw config set tools.alsoAllow '<the existing names plus the missing names, as a JSON array>'
```

Then read it back:

```bash
openclaw config get tools.alsoAllow
```

**Check:** the last `get` prints a list that holds every name above.

## 3a. Copy the briefing, routine and own-time skills into the agent's workspace

The user can ask the character to set up a morning briefing, a reminder before each meeting, or regular free time for itself. Each needs its skill in the agent's workspace. `<workspace>` is the workspace of the agent in use, in its row of `openclaw agents list` (`main` unless the user names another). The skills come from the archive of the same release, `v<version>`. The download is about 100 MB, and only these folders are written. It overwrites a folder that is there: ask first if the user edited one:

```bash
mkdir -p "<workspace>/skills"
curl -fsSL "https://github.com/yw0nam/YUI/archive/refs/tags/v<version>.tar.gz" | tar -xzf - -C "<workspace>/skills" --strip-components=2 "YUI-<version>/skills/yui-daily-briefing" "YUI-<version>/skills/yui-routine" "YUI-<version>/skills/yui-own-time"
```

**Check:** `ls "<workspace>/skills"` lists `yui-daily-briefing`, `yui-routine` and `yui-own-time`, and
`python3 "<workspace>/skills/yui-daily-briefing/scripts/briefing.py" --help` prints the usage and
exits 0. The second needs Python 3 and no spool.

## 4. The gateway restart

OpenClaw applies CLI plugin installs and channel config to a running gateway without a restart in most cases (`plugins/manage-plugins.md`, Apply changes and inspect; `gateway/configuration/hot-reload.md`, the `channels.*` row). The restart is still the safe path. Ask the user to restart the gateway in their own terminal: `openclaw gateway restart`, or, when they run it in the foreground, stop it and start it again with `openclaw gateway run`. Do not run either yourself. Wait until the user says it is done.

## 5. Prove the socket is listening

The plugin logs one line when its socket starts. Search the gateway's file log, by default `~/.openclaw/logs/openclaw-YYYY-MM-DD.log` (`logging.md`), for it. Use only lines stamped after the time you noted in step 1:

```bash
grep -F "yui: accepting clients on ws://127.0.0.1:<port>/ws" ~/.openclaw/logs/openclaw-*.log | tail -n 3
```

**Check:** a line with `yui: accepting clients on ws://127.0.0.1:<port>/ws` stamped after the time from step 1. A listening port proves nothing, because another program can hold it. If the file log does not show the line, check the registration instead, and say so to the user:

```bash
openclaw plugins inspect yui --runtime --json
```

This loads the plugin module and lists its registered tools and hooks (`plugins/manage-plugins.md`, `--runtime`).

## 6. In YUI

Ask the user to open YUI: right-click the character, choose **More**, then **Settings**, open **Connection**, and pick **OpenClaw** under "Who do you want to connect with?". The tab shows the step "2. Paste the key", with this command:

```bash
openclaw config get channels.yui.key
```

The user runs that command in their own terminal, copies the printed key, pastes it into YUI in that row, and chooses **Connect**. Never ask the user to paste the key into this chat.

**Check:** the user reports that YUI shows connected. If YUI refuses the key, go to the symptom table.

## 7. The final check

Ask the user to send one message to the character and tell you whether it replied. A reply means the turn reached OpenClaw and came back over the socket.

**Check:** the user reports the reply.

## Hand back to the user

Say this to the user, in your words:

- "OpenClaw is set up for YUI on port `<port>`, and the app is connected."
- If the agent's model runs on OpenClaw's Codex runtime: "On this runtime the reply arrives whole, through the agent's message tool, not sentence by sentence."
- If YUI still says it is waiting after a minute: "The gateway was not restarted, or the plugin is not installed. Tell me, and I will check."

## Symptoms

| What you see | Cause | Fix |
| --- | --- | --- |
| The install reports that the package or version is not found | The release has not published `openclaw-yui` at this version | Report the error text. The fix is not verified here |
| The install refuses an arbitrary npm source | The user has not trusted it, or `--force` is missing | Step 1 |
| YUI keeps saying it is waiting | The gateway was not restarted, or the plugin is not installed | Step 4, then step 1's list |
| The log holds `yui: could not listen on 127.0.0.1:<port>` | Another program holds the port | Do not stop it. Find it with `lsof -nP -iTCP:<port> -sTCP:LISTEN`, tell the user what holds it, and offer another port: `openclaw config set channels.yui.port <n>`. The user sets the same port in YUI under **Set up manually**. Then steps 4 and 5 |
| The log holds `yui: refusing to serve without channels.yui.key` | No key is set | Provision a key (step 2), then steps 4 and 5 |
| The log holds `yui: refused a hello for chat`, and the socket closes with `4401` | The key pasted in YUI differs from the gateway's | The user runs the step 6 command again and pastes the key it prints. Nothing changes on the gateway |
| The character replies, but no expression changes, and no client tool runs | An allowlist leaves the tools out, or `tools.alsoAllow` lacks the names | Step 3 |
| The character cannot see the screen, or says it cannot | `tools.alsoAllow` lacks `yui_look_screen` | Step 3 |
| The character asks its question as plain text, and no Ask card shows | `tools.alsoAllow` lacks `ask_user` | Step 3 |
| The plugin is missing from `plugins list`, or the gateway log shows a load error | The plugin failed to install or load | Report the error text from the gateway log. The fix is not verified |
| `<workspace>/skills` lacks a skill that step 3a copies, or the download ends in a `curl` or `tar` error | The archive did not arrive, or `<version>` is wrong | Run step 3a again and report the error text if it fails twice |
