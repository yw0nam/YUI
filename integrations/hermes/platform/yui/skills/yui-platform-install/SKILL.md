---
name: yui-platform-install
description: "Install, configure or repair the yui platform plugin on a Hermes host, from a YUI release tag, with no git checkout. Triggers on a request to connect Hermes Agent to YUI, a client that cannot connect to the port, a socket closing with 4401, a reply spoken with no expression, or a turn that draws no tools."
version: 0.4.0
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
plugin serves the WebSocket that the YUI desktop app connects to. It needs Hermes and Python (Python
only for the download script, standard library) and no git.

## Conventions

- From the user's prompt, take the release tag in the skill's URL (such as `v0.7.0`; the app and the
  plugin must come from it) and the port (such as `8646`). The profile is the user's, if they run one.
- Replace `<tag>`, `<port>` and `<profile>` in every command. When the user runs a profile, the
  `hermes` commands below are written with `-p <profile>`; without one, leave it out.
- Decide from the labels each key block prints and from its exit status. The key belongs to the
  gateway and the user: never print it. `config get --raw` is the command the user runs.
- `<hermes home>` is the folder that `hermes -p <profile> config path` names. Use it for every path,
  and do not assume `~/.hermes`.
- On Windows, run the commands in PowerShell and use `py -3` for `python3`. The single-quoted JSON in
  step 2 is expected to work there; step 2 gives the form for cmd. No command here was run on Windows:
  report any output that differs from a check.
- Run the steps in order. Each ends with a check. When a check fails, stop, report it, and find the
  row in the symptom table at the end.

## 0. Find the Hermes home and the version

```bash
hermes -p <profile> config path
hermes --version
```

Check: `config path` prints the full path of a file named `config.yaml`; its folder is `<hermes home>`.
`--version` prints `Hermes Agent v0.23.2` or a later version. This skill was checked on 0.23.2. On a
later version, tell the user it has not been checked there.

## 1. Copy the plugin from the release

Save this script as `yui_copy_plugin.py` in a folder outside the Hermes home:

```python
import os, pathlib, shutil, sys, tempfile, urllib.error, urllib.request, zipfile

sys.stdout.reconfigure(errors="replace")
tag, target = sys.argv[1], pathlib.Path(sys.argv[2])
root = "integrations/hermes/platform/yui/"
url = f"https://github.com/yw0nam/YUI/archive/refs/tags/{tag}.zip"
work = pathlib.Path(tempfile.mkdtemp(prefix="yui-"))
try:
    archive = work / "yui.zip"
    try:
        urllib.request.urlretrieve(url, archive)
    except urllib.error.HTTPError as e:
        sys.exit(f"{url} answered {e.code} {e.reason}; check the tag")
    with zipfile.ZipFile(archive) as zf:
        for name in zf.namelist():
            _, _, rel = name.partition("/")
            if not rel.startswith(root) or name.endswith("/"):
                continue
            sub = pathlib.PurePosixPath(rel[len(root) :])
            if ".." in sub.parts or sub.is_absolute():
                continue
            dest = work / "plugin" / sub
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(zf.read(name))
    if not (work / "plugin" / "plugin.yaml").is_file():
        sys.exit(f"the archive holds no plugin.yaml under {root}; check the tag")
    if target.is_symlink():
        sys.exit(
            f"{target} is a symlink to {os.readlink(target)}; nothing was changed. Remove the link or choose another folder"
        )
    if target.exists():
        print("replacing", target)
        shutil.rmtree(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(work / "plugin", target)
    print("copied", target)
finally:
    shutil.rmtree(work, ignore_errors=True)
```

Run it, with the plugins folder of the Hermes home as the second argument:

```bash
python3 yui_copy_plugin.py <tag> "<hermes home>/plugins/yui"
```

The script replaces an existing `yui` folder, because an older copy is the usual cause of a version
mismatch. It stops without changing anything when the target is a symlink, and when the tag does not
exist (a 404 from GitHub).

Check: the script prints `copied <path>`. Then run:

```bash
python3 -c "import pathlib,sys;p=pathlib.Path(sys.argv[1])/'plugin.yaml';print([l for l in p.read_text(encoding='utf-8').splitlines() if l.startswith('kind:')])" "<hermes home>/plugins/yui"
```

Expected output: `['kind: platform']`.

## 2. Enable the plugin and configure the platform

Enable the plugin. The flag skips the prompt about tool overrides. The command installs the plugin's
Python dependencies, which takes a moment:

```bash
hermes -p <profile> plugins enable yui --no-allow-tool-override
```

Check: prints `✓ Plugin yui enabled.`. Then this lists a `yui` row marked enabled:

```bash
hermes -p <profile> plugins list
```

Read the toolset that is already set:

```bash
hermes -p <profile> config get platform_toolsets.yui
```

On a first install this prints `Config key not set: platform_toolsets.yui` and exits 1. Then the next
command sets the whole list. When it prints a list, with one `- item` line per entry, keep every entry
and add `yui` to them.

Set the platform. Each command prints `✓ Set <key> = <value> in <path>`:

```bash
hermes -p <profile> config set platforms.yui.enabled true
hermes -p <profile> config set platforms.yui.extra.host 127.0.0.1
hermes -p <profile> config set platforms.yui.extra.port <port>
hermes -p <profile> config set platform_toolsets.yui '["hermes-cli","delegation","skills","yui"]'
hermes -p <profile> config set display.platforms.yui.show_reasoning false
```

Add the entries kept from the previous read to the list in the toolset line. Leave MCP servers out of the
list unless the user asks to restrict the platform to some: with no server named, the platform gets every
enabled MCP server.

In cmd, the single quotes do not work. Use double quotes around the value, with the inner quotes escaped:
`"[\"hermes-cli\",\"delegation\",\"skills\",\"yui\"]"`. This form was not run.

Keep the gateway's key, or create one when the gateway has none. The key never reaches your output:
decide from the words each block prints and from its exit status.

First, the config. `config get` prints the key masked, so the block never echoes `$msg`:

```bash
msg=$(hermes -p <profile> config get platforms.yui.extra.key 2>&1); st=$?
case $st:$msg in
  0:*) echo "config key present" ;;
  *:*"Config key not set"*) echo "config key absent" ;;
  *) echo "config get exited $st" ;;
esac
unset msg
```

`config key present`: keep it; the source is the config. `config key absent`: go on. Any other line:
stop and report the exit status.

Then, when the config key is absent, the environment file. `config get` does not read it, and a config
key would shadow it:

```bash
grep -Eqs '^[[:space:]]*(export[[:space:]]+)?YUI_PLATFORM_KEY[[:space:]]*=[[:space:]]*[^[:space:]#]' "$(hermes -p <profile> config env-path)" && echo "env key present" || echo "env key absent"
```

`env key present`: keep it; the source is the env file, and nothing more is written. `env key absent`:
create the key.

Create the key, only when both blocks say absent. The block writes nothing unless the key holds its
random part:

```bash
key="yui-$(python3 -c 'import secrets; print(secrets.token_hex(16))')" && [ ${#key} -eq 36 ] && hermes -p <profile> config set platforms.yui.extra.key "$key" >/dev/null 2>&1; echo "exit $?"; unset key
```

`exit 0`: the source is the config. Any other exit status: stop and report it.

In PowerShell the same three blocks read as follows. They were not run:

```powershell
$msg = "$(hermes -p <profile> config get platforms.yui.extra.key 2>&1)"; $st = $LASTEXITCODE
if ($st -eq 0) { "config key present" } elseif ($msg -like "*Config key not set*") { "config key absent" } else { "config get exited $st" }
Remove-Variable msg

if (Select-String -Quiet -ErrorAction SilentlyContinue -Path (hermes -p <profile> config env-path) -Pattern '^\s*(export\s+)?YUI_PLATFORM_KEY\s*=\s*[^\s#]') { "env key present" } else { "env key absent" }

$key = "yui-" + (py -3 -c "import secrets; print(secrets.token_hex(16))")
if ($key.Length -eq 36) { hermes -p <profile> config set platforms.yui.extra.key $key *> $null; "exit $LASTEXITCODE" } else { "no key written" }
Remove-Variable key
```

Check: run these three commands.

```bash
hermes -p <profile> config get platforms.yui.extra.port
hermes -p <profile> config get platform_toolsets.yui
hermes -p <profile> config get plugins.enabled
```

Expected output: `8646` (or the prompt's port); the list with `hermes-cli`, `delegation`, `skills` and
`yui`, one `- item` line per entry; and `- yui`.

The runtime footer must stay off. Run `hermes -p <profile> config get display.runtime_footer.enabled`.
If it prints `true`, run `hermes -p <profile> config set display.runtime_footer.enabled false`. The footer
is added to the reply text and would be spoken.

## 3. Ask the user to restart the gateway, then to paste the key in YUI

The gateway loads the plugin only when it starts. The restart belongs to the user. Do not run
`hermes gateway` yourself. Per the Hermes source (not run): from your shell it can refuse while sessions
are live, interrupt the user's turns when forced, or start a gateway inside your shell.

- **If you run inside the gateway** (a Hermes chat on a messaging platform), reply to the user:
  "Send `/restart` in this chat. Hermes restarts when it is idle." The user may run
  `hermes -p <profile> gateway restart` in a terminal of their own instead.
- **If you run outside the gateway** (a coding agent, or a Hermes CLI session, where `/restart` is not
  available), ask the user to run `hermes -p <profile> gateway restart` in their own terminal.

In both cases, first note the local time: `date "+%Y-%m-%d %H:%M:%S"` (PowerShell:
`Get-Date -Format "yyyy-MM-dd HH:mm:ss"`). Then ask, and wait until the user says the restart is done.

After the restart, ask the user to paste the gateway key in YUI, on the Connection page, in the row
"Paste the gateway key". Give the command that prints it, for the key's source from step 2:

- config: `hermes -p <profile> config get --raw platforms.yui.extra.key` (leave out `-p <profile>`
  without a profile).
- env file: the command shown in YUI prints `Config key not set` for this source. Tell the user to
  open `<env path>`, the output of `hermes -p <profile> config env-path`, and copy the value after
  `YUI_PLATFORM_KEY=`.

The user runs the command where Hermes runs. Wait until the user has pasted the key, chosen Connect
and says what YUI shows. Then run step 4; when YUI still waits or refuses, step 4's lines and the
symptom table say why. Run step 5 once YUI shows connected.

## 4. Find the log lines written after the restart

The plugin writes its lines to `agent.log` in the Hermes home. Search that file for the text below with
your file tool, or with `grep -n "yui: " "<hermes home>/logs/agent.log"` (`Select-String "yui: "` in
PowerShell). Each line starts with a local-time stamp such as `2026-11-29 19:49:40,339` (measured). Use only the
lines stamped after the time you noted in step 3: an older `accepting clients` line is from the last
start.

Check: the file holds `yui: accepting clients on ws://127.0.0.1:<port>/ws`, written after the restart.
A listening port proves nothing, because another program can hold it. This line is the proof.

Once the user has pasted the key, the app connects and the file also holds `yui: client ready chat=<id>`.
If it holds `yui: refused a hello for chat` instead, the key differs (see the symptom table).

## 5. The final check: the app's tools arrived

Ask the user to send one message to the character and tell you whether it replied, or check that YUI
shows connected. Then search `agent.log` again, after the restart. Check: it holds `yui: client ready chat=<id>`
and a `yui: client tool declared tool=yui_run chat=<id>` line. The gateway logs a tool the first time it is declared after a start. This shows that the app's tools reached the plugin; that the model uses them shows in the
character's replies. No `yui_run` line means the app's release does not match this plugin's (see the
symptom table).

## Hand back to the user

Say this to the user, in your words:

- "Hermes is set up for YUI on port `<port>`, and the app is connected."
- If YUI still says it is waiting after a minute: "The gateway was not restarted, or the plugin is not enabled. Tell me, and I will check."

## Symptoms

| What you see | Cause | Fix |
|---|---|---|
| YUI keeps saying it is waiting | The gateway was not restarted, or `yui` is not enabled | Step 3, then step 2's `plugins list` check |
| `agent.log` says `yui: could not bind` with the port | Another program holds the port | Do not stop it. Find it: `lsof -nP -iTCP:<port> -sTCP:LISTEN` (macOS, Linux), `netstat -ano \| findstr :<port>` (Windows). Tell the user what holds the port and offer another port: set `platforms.yui.extra.port` to it, then tell the user to set the same address in YUI under Connection, "Set it by hand". Then steps 3 and 4 |
| `agent.log` says `yui: refused a hello for chat`, and the socket closes with code `4401` | The key pasted in YUI differs from the gateway's | The user prints it again with the step 3 command and pastes it; nothing changes on the gateway |
| The character replies, but no expression or tool arrives; no `yui: client tool declared` line | The plugin is from a different release than the app, or `yui` is missing from `platform_toolsets.yui` | Run step 1 with the app's release tag, then steps 2 and 3 |
| `agent.log` says `yui: refusing to serve` with the host and no key | The host is not `127.0.0.1` and no key is set | Set `platforms.yui.extra.host` to `127.0.0.1`, run step 2, then steps 3 and 4 |
| After the restart the plugin does not appear as loaded | The plugin failed to load, for example a missing dependency | Read `<hermes home>/logs/errors.log` and report the error text to the user. The fix is not verified |
