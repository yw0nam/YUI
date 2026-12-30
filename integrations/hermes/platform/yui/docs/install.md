# Install

[`skills/yui-platform-install/SKILL.md`](../skills/yui-platform-install/SKILL.md) walks a host through
the whole install, one checked step at a time: the plugin install from the release tag, the platform
config, the gateway restart by the user, and the log lines that prove the connection. The rest of this
section is the reference the skill draws on.

The plugin needs Hermes Agent v1.0.0 or later. Its `plugin.yaml` declares this as `requires_hermes`,
so an older Hermes skips the plugin and logs `requires hermes >=1.0.0, running <version>`.

The Hermes home is the folder of the file that `hermes config path` prints (add `-p <profile>` to every
`hermes` command when the gateway runs under a profile). The gateway loads plugins from the `plugins/`
folder of the Hermes home. The setup skill installs the plugin with Hermes's plugin installer, pinned
to the commit of the release tag that matches the app:

```bash
sha=$(git ls-remote https://github.com/yw0nam/yui-hermes 'refs/tags/<tag>' | cut -f1)
hermes plugins install yw0nam/yui-hermes --ref "$sha" --force --enable --yes-deps
```

[`yw0nam/yui-hermes`](https://github.com/yw0nam/yui-hermes) holds the plugin and the shared YUI skills,
generated from this repository: its `main` follows this `main`, and each release after v0.9.0 has its
tag there. `--ref` takes a full 40-character commit SHA and refuses a tag name. The installer clones the
repository into `<Hermes home>/plugins/yui`, named `yui` after the plugin id. `--yes-deps` installs `aiohttp` without a prompt, `--enable` enables
the plugin, and `--force` replaces an existing `yui` folder and keeps it enabled.
`hermes plugins update yui` does not move a pinned plugin: to change release, run the install again
with the new tag's commit. An install into a running gateway reloads the plugin and restarts the yui
platform, so a connected client drops and connects again (measured on Hermes v1.1.2).

The plugin registers its skills with Hermes as `yui:<skill>`: `yui:yui-speaking`, `yui:yui-control`,
`yui:yui-daily-briefing`, `yui:yui-routine`, `yui:yui-own-time` and `yui:thread-producer`. The bare name
does not find them, in `skill_view` or in a saved job, and `hermes skills list` does not show them.

### Follow `main`

Without `--ref` the plugin is not pinned, and the gateway updates it by itself: once a day
(`plugins.auto_update_check_hours`, default 24) it looks for a new commit, scans it and installs it. Hermes
v1.1.0 or later then restarts only the yui platform; on an older one, restart the gateway to finish the
update. The plugin can be newer than the app.

```bash
hermes -p <profile> plugins install yw0nam/yui-hermes --force --enable --yes-deps
hermes -p <profile> config set plugins.auto_apply true
hermes -p <profile> config set agent.restart_drain_timeout 60
```

- Hermes refuses the install when the plugin it replaces is pinned (`Plugin 'yui' is pinned`). Run
  `hermes -p <profile> plugins remove yui` first. The removal takes `yui` out of
  `platform_toolsets.yui`, and the install does not put it back: run `hermes -p <profile> yui setup`
  afterwards, or the character has no expressions and no app tools. Without `--port` it keeps the port
  that is set. Then restart the gateway.
- `plugins.auto_apply` is off by default on Hermes v1.0.0.
- With `agent.restart_drain_timeout` at its default, 0, an update that lands during a reply loses that
  reply; with 60 the reply arrives first (each measured 3 of 3 on v1.1.2). Keep a higher value that is set.
- A conversation that has already read a skill can keep using the text it read. A new one reads the new
  text.
- Hermes leaves an update that adds a tool, a hook or a dependency, or that its scan does not pass, for
  the user: `hermes -p <profile> plugins update yui`.

### Move from copied skills

A profile set up from v0.9.0 or older can hold copies of the six skills in `<Hermes home>/skills`. They no
longer update, and they stand beside the plugin's own. Move in this order:

1. Install the plugin, as above.
2. In `SOUL.md`, and in the prompt and the `skills` of every saved job, change each of the six names to `yui:<skill>`.
   `hermes -p <profile> cron edit <job id> --skill yui:yui-own-time` replaces a job's whole list, so repeat
   `--skill` for each skill it keeps. A job that names a bare skill runs without it once the copy is gone.
3. Point every path to `briefing.py` or `meeting_reminder.py` at the same file under
   `<Hermes home>/plugins/yui/skills/`, and set `SKILL_DIR` in the profile's `.env` to
   `<Hermes home>/plugins/yui/skills/yui-daily-briefing`. Hermes runs a job's script only from
   `<Hermes home>/scripts/`, and picks the interpreter by the file's extension. Such a job keeps a small
   `.sh` file there, set with `hermes -p <profile> cron edit <job id> --script <name>.sh`:

   ```sh
   exec python3 "$HERMES_HOME/plugins/yui/skills/yui-routine/scripts/meeting_reminder.py" --plan <plan file> due
   ```

4. Restart the gateway and run one job of each kind: `hermes -p <profile> cron run <job id>`.
5. Show the user the copies and where they differ from the plugin's (`diff -r`), and remove them once the
   user agrees. Text or files the user added to a copy move to a skill of their own first.
6. Run the same jobs again.

## Enable

After the install, one command configures the platform. `hermes gateway setup` does the same from its
YUI entry, which asks for the port:

```bash
hermes -p <profile> yui setup --port 8646
```

A run sets these keys:

| Key | Value |
|---|---|
| `platforms.yui.enabled` | `true` |
| `platforms.yui.extra.host` | `127.0.0.1`, when no host is set |
| `platforms.yui.extra.port` | the port given, else `8646` when no port is set |
| `platform_toolsets.yui` | the entries it holds, plus each of `hermes-cli`, `delegation`, `skills` and `yui` that is missing |
| `display.platforms.yui.show_reasoning` | `false` |
| `display.platforms.yui.runtime_footer.enabled` | `false` |

A run restores any of the four toolsets the user removed and keeps every other entry, so it is safe to
repeat. It stores a key when the gateway has none, as the `key` row below says, and never prints it.
It changes nothing when Hermes refuses a write, for example in managed mode, and exits 1. After it the
user restarts the gateway: `/restart` in a gateway chat, or `hermes gateway restart` in their own
terminal.

`platform_toolsets.yui` has to be listed: without it the platform falls back to a default toolset
and the model never sees `generate_express`. The `yui` toolset is this plugin's own; `hermes-cli`
carries the general tools, `delegation` carries `delegate_task`, and `skills` lets the model read
skills.

MCP servers reach the platform through the same list. With no MCP server named the platform gets
every enabled one. Naming servers restricts the platform to them, and `no_mcp` gives it none. Leave the
list as it is unless the user asks to restrict the platform. The yui platform carries
`generate_express` itself.

On Hermes, Express cues arrive on the WebSocket transport only; Chat Completions carries none, because the Hermes API server does not pass a request's tools to its model.

| Key | Default | Meaning |
|---|---|---|
| `host` | `127.0.0.1` | Bind address of the WebSocket server |
| `port` | `8646` | Port of the WebSocket server |
| `key` | unset | Key the `hello` frame must carry. When unset, `YUI_PLATFORM_KEY` in the profile env file or process environment sets it; setup stores a new key there when neither is set. `platforms.yui.extra.key`, when set, is the one used. The platform refuses to start without a key. A web page outside the YUI app and loopback origins is refused |

The YUI app connects to this server when the user picks Hermes Agent on its Connection tab. The key
belongs to the gateway: the user prints it with `hermes -p <profile> yui key`
and pastes it into the Connection tab, and the app connects once the socket accepts.

One display setting is required for a voice client, under `display.platforms.yui`: `show_reasoning: false`,
which setup writes, because with it on the gateway prepends the reasoning to the reply text and the
reasoning gets spoken.

```yaml
display:
  platforms:
    yui:
      show_reasoning: false
```

The runtime footer is off by default, and its global switch is `display.runtime_footer.enabled`. Turned
on, the footer is concatenated into the reply text, so the model name and working directory get
spoken. Setup turns the footer off for this platform with `display.platforms.yui.runtime_footer.enabled`,
which overrides the global switch.

The live reasoning stream is a separate switch, off by default and global to the gateway:

```yaml
plugins:
  stream_reasoning_deltas: true
```

With it on the client receives the reasoning as it is written, and the `render` frame carries the
streamed text.

Run the plugin from the same release as the app. The plugin's `ready` frame names its version, which is the app's, and `hermes plugins list` shows it. When the app is on a different version, the connection stays up, and the status label and the Connection tab say so.

## Without an agent

A person who runs the commands by hand follows these steps on the computer where Hermes runs, with
`-p <profile>` on each `hermes` command when the gateway runs under a profile:

1. Install the plugin, as above.
2. Run `hermes -p <profile> gateway setup`, choose YUI and answer the port, or run
   `hermes -p <profile> yui setup --port <port>`.
3. Print the key with `hermes -p <profile> yui key`.
4. Start the gateway, or restart it with `hermes -p <profile> gateway restart` when it runs.
5. In YUI, open the Connection tab, pick Hermes Agent and paste the key.

The Connection tab connects to the preset's address, `http://127.0.0.1:8646`. For another port, use its **Set up manually** group under **Advanced** to give the address.

## Development

A developer with a checkout can link the folder instead of copying it:

```bash
ln -s "$PWD/integrations/hermes/platform/yui" "<Hermes home>/plugins/yui"
```

## Reaching it from outside the machine

Expose the WebSocket port, and only that port: the gateway's own API server is a separate
service and this transport does not use it. Most tunnels forward WebSocket upgrades on an
ordinary HTTPS route, so `https://<tunnel-host>` as the chat address (Connection, Advanced, Set up manually) is enough. Keep `host` at
`127.0.0.1` with the tunnel connecting locally.

## Not measured

- The output of `hermes gateway restart`, and whether it runs at all from a shell that is not the user's terminal.
- Every command in the skill on Windows.
- A gateway that runs under a named profile.
- `/restart` sent while the app is connected.
