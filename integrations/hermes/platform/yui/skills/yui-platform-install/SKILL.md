---
name: yui-platform-install
description: "Install, configure or repair the yui platform plugin on a Hermes host, from a YUI release tag, with no git checkout. Triggers on a request to connect Hermes Agent to YUI, a client that cannot connect to the port, a socket closing with 4401, a reply spoken with no expression, or a turn that draws no tools."
version: 0.3.0
author: yw0nam
platforms: [linux, macos, windows]
prerequisites:
  commands: [hermes, python3]
metadata:
  hermes:
    tags: [yui, platform, push, install, websocket]
---

# yui platform install

This skill installs the yui platform plugin on the computer where the Hermes gateway runs. The
plugin serves the WebSocket that the YUI desktop app connects to. It needs Hermes and Python
(Python only for the download script, standard library) and no git.

From the user's prompt, take these values:

- **The release tag** in the skill's URL, such as `v0.7.0`. Every file comes from this tag. The app
  and the plugin must come from the same release.
- **The port**, such as `8646`.
- **The key**, such as `yui-1a2b3c4d5e6f`.
- **The Hermes profile**, only if the user runs one. Otherwise use no profile.

Replace `<tag>`, `<port>`, `<key>` and `<profile>` in every command. Without a profile, leave out
`-p <profile>` from every `hermes` command.

On Windows, run the commands in PowerShell or cmd. If `python3` does not run, use `python`.

Run the steps in order. Each ends with a check. When a check fails, stop and report the failure
with the symptom table at the end.

## 0. Find the Hermes home

```bash
hermes -p <profile> config path
```

Check: prints the full path of a file named `config.yaml`. Its folder is the **Hermes home**, written
`<hermes home>` below. Use it for every path in this skill, and do not assume `~/.hermes`.

## 1. Copy the plugin from the release

Save this script as `yui_copy_plugin.py` in a folder outside the Hermes home:

```python
import pathlib, shutil, sys, tempfile, urllib.request, zipfile

tag, target = sys.argv[1], pathlib.Path(sys.argv[2])
work = pathlib.Path(tempfile.mkdtemp(prefix="yui-"))
archive = work / "yui.zip"
urllib.request.urlretrieve(f"https://github.com/yw0nam/YUI/archive/refs/tags/{tag}.zip", archive)
with zipfile.ZipFile(archive) as zf:
    zf.extractall(work / "src")
found = list((work / "src").glob("*/integrations/hermes/platform/yui/plugin.yaml"))
if len(found) != 1:
    sys.exit(f"expected one plugin.yaml in the archive, found {len(found)}; check the tag")
source = found[0].parent
if target.exists():
    shutil.rmtree(target)
target.parent.mkdir(parents=True, exist_ok=True)
shutil.copytree(source, target)
print("copied", target)
```

Run it, with the plugins folder of the Hermes home as the second argument:

```bash
python3 yui_copy_plugin.py <tag> "<hermes home>/plugins/yui"
```

The script replaces the `yui` folder if one exists. An older copy is the usual cause of a version
mismatch, so do not keep it.

Check: the script prints `copied` and the folder path. Then run:

```bash
python3 -c "import pathlib,sys;p=pathlib.Path(sys.argv[1])/'plugin.yaml';print([l for l in p.read_text(encoding='utf-8').splitlines() if l.startswith('kind:')])" "<hermes home>/plugins/yui"
```

Expected output: `['kind: platform']`.

## 2. Enable the plugin and configure the platform

Enable the plugin. The flag skips the prompt about tool overrides:

```bash
hermes -p <profile> plugins enable yui --no-allow-tool-override
```

Check: prints `✓ Plugin yui enabled.`, and this lists a `yui` row marked enabled:

```bash
hermes -p <profile> plugins list
```

Read the toolset that is already set. Its entries must stay, because the next command replaces the whole list:

```bash
hermes -p <profile> config get platform_toolsets.yui
```

Set the platform. Each command prints `✓ Set <key> = <value> in <path>`; the key's value is shown as `***`:

```bash
hermes -p <profile> config set platforms.yui.enabled true
hermes -p <profile> config set platforms.yui.extra.host 127.0.0.1
hermes -p <profile> config set platforms.yui.extra.port <port>
hermes -p <profile> config set platforms.yui.extra.key <key>
hermes -p <profile> config set platform_toolsets.yui '["hermes-cli","delegation","skills","yui"]'
hermes -p <profile> config set display.platforms.yui.show_reasoning false
```

The toolset list must include every entry the previous `config get` printed. If the character uses MCP
servers, add their names to the list, for example `'["hermes-cli","delegation","skills","yui","<mcp name>"]'`.
A list with `no_mcp` gives the platform no MCP server.

On Windows cmd, the single quotes do not work. Use double quotes around the value and escape the inner
quotes: `"[\"hermes-cli\",\"delegation\",\"skills\",\"yui\"]"`. This form was not run.

Check: run these three commands.

```bash
hermes -p <profile> config get platforms.yui.extra.port
hermes -p <profile> config get platform_toolsets.yui
hermes -p <profile> config get plugins.enabled
```

Expected output: `8646` (or the prompt's port); the list, one `- item` line per entry, with `hermes-cli`,
`delegation`, `skills` and `yui`; and `- yui`.

The runtime footer must stay off. Run `hermes -p <profile> config get display.runtime_footer.enabled`.
If it prints `true`, run `hermes -p <profile> config set display.runtime_footer.enabled false`. The footer
is added to the reply text and would be spoken.

## 3. Restart the gateway

The gateway loads the plugin only when it starts. Which restart applies depends on where you run.

**If you run in a shell outside the Hermes gateway** (a coding agent, or a terminal of the user), run:

```bash
hermes -p <profile> gateway restart
```

Without a profile, run `hermes gateway restart`. The restart waits for turns in progress to finish when
the gateway is idle.

**If you are the Hermes agent inside this gateway**, you cannot restart it from your shell. Do not try.
Finish steps 0 to 2, then tell the user: "Send `/restart` in this chat. Hermes restarts when it is
idle. Or run `hermes -p <profile> gateway restart` in a terminal." Wait until the user says the
restart is done, then run the check below.

Check: after the gateway starts again, run this command.

```bash
python3 -c "import socket;s=socket.socket();s.settimeout(2);print('listening' if s.connect_ex(('127.0.0.1',<port>))==0 else 'not listening');s.close()"
```

`not listening` after a minute means the restart did not happen: check the symptom table. `listening`
alone proves nothing, because another program can hold the port (an ssh tunnel to another computer's
gateway did, on the machine this skill was tested on). Step 4's log line is the proof.

## 4. Read the gateway log

The plugin's lines go to `agent.log` in the Hermes home:

```bash
python3 -c "import pathlib,sys;p=pathlib.Path(sys.argv[1])/'logs'/'agent.log';print([l for l in p.read_text(encoding='utf-8',errors='replace').splitlines() if 'yui:' in l][-3:])" "<hermes home>"
```

Check: the output includes `yui: accepting clients on ws://127.0.0.1:<port>/ws`. The app connects by
itself, retrying every few seconds. When it connects, the log adds `yui: client ready chat=<id>`. Run
the command again after the app has been open for a minute. If the line does not appear, the key in the
app and the key in `config.yaml` differ (see the symptom table). If the accepting line is missing,
read `<hermes home>/logs/errors.log` for the plugin's load error.

## Hand back to the user

Say this to the user, in your words:

- "Hermes is set up for YUI on port `<port>`. YUI is already waiting and connects by itself. You do not paste anything else."
- If YUI still says it is waiting after a minute: "The gateway was not restarted, or the plugin is not enabled. Tell me, and I will check."
- If YUI says Hermes has a different key: "The key in Hermes's config is not the key in the setup prompt. Copy the setup prompt again and run this setup again."

## Symptoms

| What you see | Cause | Fix |
|---|---|---|
| YUI keeps saying it is waiting | The gateway was not restarted, or `yui` is not enabled | Step 3, then step 2's `plugins list` check |
| `agent.log` says `yui: could not bind 127.0.0.1:<port>` | Another program uses the port | Stop the other program. The port must match the one in the app's setup prompt |
| The socket closes with code `4401` | The key in the config differs from the key the app sent | Run step 2 with the key from the setup prompt, then step 3 |
| The character replies, but no expression or tool arrives | The plugin is from a different release than the app, or `yui` is missing from `platform_toolsets.yui` | Run step 1 with the app's release tag, then step 2's check |
| `agent.log` says `yui: refusing to serve <host> without a key` | The host is not `127.0.0.1` and no key is set | Set `platforms.yui.extra.host` to `127.0.0.1` and the key, then step 2's check |
| After the restart the plugin does not appear as loaded | The plugin failed to load, for example an import error from a missing dependency | Read `<hermes home>/logs/errors.log` and report the error text to the user. The fix is not verified |
