---
name: yui-platform-install
description: "Install, configure or repair the yui platform plugin on a Hermes host, from a YUI release tag, with no git checkout. Triggers on a request to connect Hermes Agent to YUI, a client that cannot connect to the port, a socket closing with 4401, a reply spoken with no expression, or a turn that draws no tools."
version: 0.2.0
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
plugin serves the WebSocket that the YUI desktop app connects to. It needs Python and no git.

From the user's prompt, take these values:

- **The release tag** in the skill's URL, such as `v0.7.0`. Every file comes from this tag. The app
  and the plugin must come from the same release.
- **The port**, such as `8646`.
- **The key**, such as `yui-1a2b3c4d5e6f`.
- **The Hermes profile**, only if the user runs one. Otherwise use no profile.

Replace `<tag>`, `<port>`, `<key>` and `<profile>` in every command. Without a profile, leave out
`-p <profile>` from `hermes` commands, and use `~/.hermes` in place of `~/.hermes/profiles/<profile>`.

On Windows, run the commands in PowerShell or cmd. If `python3` does not run, use `python`.

Run the steps in order. Each ends with a check. When a check fails, stop and report the failure
with the symptom table at the end.

## 1. Copy the plugin from the release

Save this script as `yui_copy_plugin.py` in a folder outside `~/.hermes`:

```python
import pathlib, shutil, sys, tempfile, urllib.request, zipfile

tag = sys.argv[1]
profile = sys.argv[2] if len(sys.argv) > 2 else ""
home = pathlib.Path.home() / ".hermes"
targets = [home / "plugins" / "yui"]
if profile:
    targets.append(home / "profiles" / profile / "plugins" / "yui")

work = pathlib.Path(tempfile.mkdtemp(prefix="yui-"))
archive = work / "yui.zip"
urllib.request.urlretrieve(f"https://github.com/yw0nam/YUI/archive/refs/tags/{tag}.zip", archive)
with zipfile.ZipFile(archive) as zf:
    zf.extractall(work / "src")
found = list((work / "src").glob("*/integrations/hermes/platform/yui/plugin.yaml"))
if len(found) != 1:
    sys.exit(f"expected one plugin.yaml in the archive, found {len(found)}; check the tag")
source = found[0].parent
for target in targets:
    if target.exists():
        shutil.rmtree(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(source, target)
    print("copied", target)
```

Run it:

```bash
python3 yui_copy_plugin.py <tag> <profile>
```

Without a profile, run `python3 yui_copy_plugin.py <tag>`. The script replaces the `yui` folder if one
exists. An older copy is the usual cause of a version mismatch, so do not keep it.

Check: the script prints one `copied` line per folder. Then run:

```bash
python3 -c "import pathlib;p=pathlib.Path.home()/'.hermes'/'profiles'/'<profile>'/'plugins'/'yui'/'plugin.yaml';print([l for l in p.read_text(encoding='utf-8').splitlines() if l.startswith('kind:')])"
```

Without a profile, use `pathlib.Path.home()/'.hermes'/'plugins'/'yui'/'plugin.yaml'`. Expected output:
`['kind: platform']`.

## 2. Check the dependency

The plugin needs `aiohttp` version 3.12 or later. Check it with the Python that runs Hermes:

```bash
python3 -c "import aiohttp;print(aiohttp.__version__)"
```

Check: prints `3.12.0` or a later version. If the import fails, install it with
`python3 -m pip install "aiohttp>=3.12"`, then run the check again.

## 3. Enable the plugin and write its config

Enable the plugin with the Hermes CLI:

```bash
hermes -p <profile> plugins enable yui
```

Then save this script as `yui_configure.py` next to the first one. It backs up `config.yaml` to
`config.yaml.bak`, then sets the platform block, its toolset and the reasoning display. It keeps
the other entries. Rewriting the file drops YAML comments.

```python
import pathlib, shutil, sys
import yaml

port = int(sys.argv[1])
key = sys.argv[2]
profile = sys.argv[3] if len(sys.argv) > 3 else ""
home = pathlib.Path.home() / ".hermes"
config = (home / "profiles" / profile if profile else home) / "config.yaml"

if config.exists():
    shutil.copy2(config, config.with_name(config.name + ".bak"))
data = (yaml.safe_load(config.read_text(encoding="utf-8")) if config.exists() else None) or {}

yui = data.setdefault("platforms", {}).setdefault("yui", {})
yui["enabled"] = True
yui.setdefault("extra", {}).update({"host": "127.0.0.1", "port": port, "key": key})

toolsets = data.setdefault("platform_toolsets", {})
names = list(toolsets.get("yui") or [])
toolsets["yui"] = names + [t for t in ["hermes-cli", "delegation", "skills", "yui"] if t not in names]

data.setdefault("display", {}).setdefault("platforms", {}).setdefault("yui", {})["show_reasoning"] = False

config.write_text(yaml.safe_dump(data, sort_keys=False, allow_unicode=True), encoding="utf-8")
print("written", config)
```

Run it with the port, the key and the profile, in that order:

```bash
python3 yui_configure.py <port> <key> <profile>
```

Without a profile, run `python3 yui_configure.py <port> <key>`.

Check: run this command. Expected output: `True 127.0.0.1 <port> True True True`.

```bash
python3 -c "import yaml,pathlib;d=yaml.safe_load(pathlib.Path.home().joinpath('.hermes','profiles','<profile>','config.yaml').read_text(encoding='utf-8'));y=d['platforms']['yui'];print(y['enabled'],y['extra']['host'],y['extra']['port'],'yui' in d['plugins']['enabled'],bool(y['extra'].get('key')),d['display']['platforms']['yui']['show_reasoning'] is False)"
```

Without a profile, use `pathlib.Path.home().joinpath('.hermes','config.yaml')`. The fifth value is `True`
when the key is set, and the last value is `True` when reasoning is hidden.

The runtime footer must stay off. If `display.runtime_footer.enabled` is `true` in `config.yaml`, set it
to `false`. The footer is added to the reply text and would be spoken.

If the character uses MCP servers, add their names to the `platform_toolsets.yui` list in `config.yaml`.
The list must keep `skills`, so the model can read skills. A list with `no_mcp` gives the platform no
MCP server.

## 4. Restart the gateway

The gateway loads the plugin only when it starts. Which restart applies depends on where you run.

**If you run in a shell outside the Hermes gateway** (a coding agent, or a terminal of the user), run:

```bash
hermes -p <profile> gateway restart
```

Without a profile, run `hermes gateway restart`. The restart waits for turns in progress to finish when
the gateway is idle.

**If you are the Hermes agent inside this gateway**, you cannot restart it from your shell. Do not try.
Finish steps 1 to 3, then tell the user: "Send `/restart` in this chat. Hermes restarts when it is
idle. Or run `hermes -p <profile> gateway restart` in a terminal." Wait until the user says the
restart is done, then run the check below.

Check: after the gateway starts again, run this command. Expected output: `listening`.

```bash
python3 -c "import socket;s=socket.socket();s.settimeout(2);print('listening' if s.connect_ex(('127.0.0.1',<port>))==0 else 'not listening');s.close()"
```

If it prints `not listening` after a minute, the restart did not happen. Check the symptom table.

## 5. Read the gateway log

Run this command:

```bash
python3 -c "import pathlib;p=pathlib.Path.home().joinpath('.hermes','profiles','<profile>','logs','gateway.log');print([l for l in p.read_text(encoding='utf-8',errors='replace').splitlines() if 'yui:' in l][-3:])"
```

Check: the output includes `yui: accepting clients on ws://127.0.0.1:<port>/ws`. The app connects by
itself, retrying every few seconds. When it connects, the log adds `yui: client ready chat=<id>`. Run
the command again after the app has been open for a minute. If the line does not appear, the key in the
app and the key in `config.yaml` differ (see the symptom table).

## Hand back to the user

Say this to the user, in your words:

- "Hermes is set up for YUI on port `<port>`. YUI is already waiting and connects by itself. You do not paste anything else."
- If YUI still says it is waiting after a minute: "The gateway was not restarted, or the plugin is not enabled. Tell me, and I will check."
- If YUI says Hermes has a different key: "The key in Hermes's `config.yaml` is not the key in the setup prompt. Copy the setup prompt again and run this setup again."

## Symptoms

| What you see | Cause | Fix |
|---|---|---|
| YUI keeps saying it is waiting | The gateway was not restarted, or `yui` is not in `plugins.enabled` | Step 4, then step 3's check |
| The gateway log says `yui: could not bind 127.0.0.1:<port>` | Another program uses the port | Stop the other program. The port must match the one in the app's setup prompt |
| The socket closes with code `4401` | The key in `config.yaml` differs from the key the app sent | Run step 3 with the key from the setup prompt, then step 4 |
| The character replies, but no expression or tool arrives | The plugin is from a different release than the app, or `yui` is missing from `platform_toolsets.yui` | Run step 1 with the app's release tag, then step 3's check |
| The gateway log says `yui: refusing to serve <host> without a key` | The host is not `127.0.0.1` and no key is set | Set `host` to `127.0.0.1` and the key, then step 3's check |
| The step 2 import fails | `aiohttp` is missing or older than 3.12 | Step 2 |
