---
name: yui-platform-install
description: "Install, configure or repair the yui platform plugin on a Hermes host, from a YUI release tag, with Hermes's own plugin installer. Triggers on a request to connect Hermes Agent to YUI, a client that cannot connect to the port, a socket closing with 4401, a reply spoken with no expression, or a turn that draws no tools."
version: 0.9.0
author: yw0nam
platforms: [linux, macos, windows]
prerequisites:
  commands: [hermes, git]
metadata:
  hermes:
    tags: [yui, platform, install, websocket]
---

# yui platform install

This skill installs the yui platform plugin on the computer where the Hermes gateway runs. The
plugin serves the WebSocket that the YUI desktop app connects to. It needs Hermes and git (Hermes's
plugin installer clones with it).

## Conventions

- From the user's prompt, take the release tag in the skill's URL (such as `v0.9.0`; the app and the
  plugin must come from it) and the port (such as `8646`). The profile is the user's, if they run one.
- Replace `<tag>`, `<port>` and `<profile>` in every command. When the user runs a profile, the
  `hermes` commands below are written with `-p <profile>`; without one, leave it out.
- The key belongs to the gateway and the user: never print it, and do not run `hermes yui key`
  yourself. The user runs it.
- `<hermes home>` is the folder that `hermes -p <profile> config path` names. Use it for every path,
  and do not assume `~/.hermes`.
- On Windows, run the commands in PowerShell. No command here was run on Windows: report any output
  that differs from a check.
- Run the steps in order. Each ends with a check. When a check fails, stop, report it, and find the
  row in the symptom table at the end.

## 0. Find the Hermes home and the version

```bash
hermes -p <profile> config path
hermes --version
```

Check: `config path` prints the full path of a file named `config.yaml`; its folder is `<hermes home>`.
`--version` prints `Hermes Agent v1.0.0` or a later version; an older Hermes skips the plugin. On 1.0.0,
steps 0, 1, 2 and 4 were checked; steps 3 and 5 were last run on 0.23.2. On any other version, tell the
user it has not been checked there.

## 1. Install the plugin from the release

The plugins folder of the Hermes home may hold a development link named `yui`. Check it first:

```bash
[ -L "<hermes home>/plugins/yui" ] && echo "yui is a link" || echo "no link"
```

In PowerShell: `if ((Get-Item "<hermes home>/plugins/yui" -ErrorAction SilentlyContinue).LinkType) { "yui is a link" } else { "no link" }`.
`yui is a link`: stop, nothing was changed. Tell the user, who removes the link or keeps it.

Hermes's installer pins a plugin to a full commit SHA, not to a tag. Find the commit of the release
tag:

```bash
git ls-remote https://github.com/yw0nam/YUI 'refs/tags/<tag>^{}'
```

Check: prints one line, a 40-character SHA and `refs/tags/<tag>^{}`. That SHA is `<sha>`. No line
means the tag does not exist: check it.

Install the plugin and enable it. `--yes-deps` answers the question about its Python dependency
(`aiohttp`), and `--force` replaces a `yui` folder that is already there, from an older release or an
earlier copy, and keeps it enabled:

```bash
hermes -p <profile> plugins install yw0nam/YUI/integrations/hermes/platform/yui --ref <sha> --force --enable --yes-deps
```

Check: prints `Location: <hermes home>/plugins/yui`, then `✓ Plugin yui enabled.` on a first install
or `Replacement installed; plugin selection was not changed.` on a replacement. Then this lists a
`yui` row marked enabled, at the version of `<tag>`:

```bash
hermes -p <profile> plugins list
```

To move to another release, run this step again with that release's tag. `hermes plugins update yui`
does not move a pinned plugin: it exits 1 and prints the install command to run. The install also
reloads the plugin inside a running gateway, while the connected YUI clients keep the copy the gateway
loaded at its start until it restarts (measured on Hermes v0.23.2). After a replacement, run steps 1a
and 2 too: they are safe to repeat.

## 1a. Copy the briefing, routine and own-time skills from the release

The user can ask the character to set up a morning briefing, a reminder before each meeting, or regular
free time for itself. Each needs its skill in the profile. The skills come from the archive of the
same release; `<version>` is `<tag>` without the `v`. The download is about 100 MB, and only these
folders are written. It overwrites a folder that is there: ask first if the user edited one:

```bash
mkdir -p "<hermes home>/skills"
curl -fsSL "https://github.com/yw0nam/YUI/archive/refs/tags/<tag>.tar.gz" | tar -xzf - -C "<hermes home>/skills" --strip-components=2 "YUI-<version>/skills/yui-daily-briefing" "YUI-<version>/skills/yui-routine" "YUI-<version>/skills/yui-own-time"
```

On Windows, run these two lines in Git Bash, which comes with git.

Check: `ls "<hermes home>/skills"` lists `yui-daily-briefing`, `yui-routine` and `yui-own-time`, and
`python3 "<hermes home>/skills/yui-daily-briefing/scripts/briefing.py" --help` prints the usage and
exits 0. The second needs Python 3 and no spool.

## 2. Configure the platform

One command configures the platform. It enables it, sets the host and the port, adds each of the
`hermes-cli`, `delegation`, `skills` and `yui` toolsets the profile lacks, turns the reasoning and the
runtime footer off for this platform, and creates the gateway's key when the gateway has none. It
keeps what is already set, except the port, which becomes `<port>`, and never prints the key:

```bash
hermes -p <profile> yui setup --port <port>
```

Check: the command exits 0 and prints these two lines:

```
Print the key for YUI's Connection tab: hermes yui key
Restart the gateway for changes to take effect: hermes gateway restart
```

Then run these three commands.

```bash
hermes -p <profile> config get platforms.yui.extra.port
hermes -p <profile> config get platform_toolsets.yui
hermes -p <profile> config get plugins.enabled
```

Expected output: `<port>`; the list with `hermes-cli`, `delegation`, `skills` and `yui`, one `- item`
line per entry, and any other entry the profile had; and a list with one `- yui` line, which may also
hold other plugins.

## 3. Ask the user to restart the gateway, then to paste the key in YUI

The gateway runs the installed plugin fully only after a restart. The restart belongs to the user.
Do not run `hermes gateway` yourself. Per the Hermes source (not run): from your shell it can refuse
while sessions are live, interrupt the user's turns when forced, or start a gateway inside your shell.

- **If you run inside the gateway** (a Hermes chat on a messaging platform), reply to the user:
  "Send `/restart` in this chat. Hermes restarts when it is idle." The user may run
  `hermes -p <profile> gateway restart` in a terminal of their own instead.
- **If you run outside the gateway** (a coding agent, or a Hermes CLI session, where `/restart` is not
  available), ask the user to run `hermes -p <profile> gateway restart` in their own terminal.

In both cases, first note the local time: `date "+%Y-%m-%d %H:%M:%S"` (PowerShell:
`Get-Date -Format "yyyy-MM-dd HH:mm:ss"`). Then ask, and wait until the user says the restart is done.

After the restart, ask the user to paste the key in YUI, on the Connection tab, in the row
"Paste the key". Give the command that prints it: `hermes -p <profile> yui key` (leave out
`-p <profile>` without a profile).

The user runs the command where Hermes runs. Check: the user says they pasted the key and chose Connect,
and tells you what YUI shows. Then run step 4; when YUI still waits or refuses, step 4's lines and the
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
| YUI keeps saying it is waiting | The gateway was not restarted, or `yui` is not enabled | Step 3, then step 1's `plugins list` check |
| `agent.log` says `yui: could not bind` with the port | Another program holds the port | Do not stop it. Find it: `lsof -nP -iTCP:<port> -sTCP:LISTEN` (macOS, Linux), `netstat -ano \| findstr :<port>` (Windows). Tell the user what holds the port and offer another port: run step 2 again with `--port <other port>`, then tell the user to set the same address in YUI under Connection, "Set up manually". Then steps 3 and 4 |
| `agent.log` says `yui: refused a hello for chat`, and the socket closes with code `4401` | The key pasted in YUI differs from the gateway's | The user prints it again with `hermes -p <profile> yui key` and pastes it; nothing changes on the gateway |
| The character replies, but no expression or tool arrives; no `yui: client tool declared` line | The plugin is from a different release than the app, or `yui` is missing from `platform_toolsets.yui` | Run steps 1 and 1a with the app's release tag, then steps 2 and 3 |
| `agent.log` says `yui: refusing to serve without a key` | No key is set | Run step 2, which creates the key, then steps 3 and 4 |
| After the restart the plugin does not appear as loaded | The plugin failed to load, for example a missing dependency | Read `<hermes home>/logs/errors.log` and report the error text to the user. The fix is not verified |
| `ls "<hermes home>/skills"` lacks a skill that step 1a copies, or the download ends in a `curl` or `tar` error | The archive did not arrive, or `<version>` does not match `<tag>` | Run step 1a again and report the error text if it fails twice |
| `agent.log` says `requires hermes >=1.0.0, running <version>` | Hermes is older than v1.0.0, so it skips the plugin | Update Hermes Agent to v1.0.0 or later, then step 3 |
