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
sha=$(git ls-remote https://github.com/yw0nam/YUI 'refs/tags/<tag>^{}' | cut -f1)
hermes plugins install yw0nam/YUI/integrations/hermes/platform/yui --ref "$sha" --force --enable --yes-deps
```

`--ref` takes a full 40-character commit SHA and refuses a tag name; the tag is annotated, so `^{}`
names its commit. The installer clones only the plugin's folder into `<Hermes home>/plugins/yui`,
named `yui` after the plugin id. `--yes-deps` installs `aiohttp` without a prompt, `--enable` enables
the plugin, and `--force` replaces an existing `yui` folder and keeps it enabled.
`hermes plugins update yui` does not move a pinned plugin: to change release, run the install again
with the new tag's commit.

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

On Hermes, expression cues arrive on the push transport only; Chat Completions and Responses carry none, because the Hermes API server does not pass a request's tools to its model.

| Key | Default | Meaning |
|---|---|---|
| `host` | `127.0.0.1` | Bind address of the WebSocket server |
| `port` | `8646` | Port of the WebSocket server |
| `key` | unset | Key the `hello` frame must carry. When this key is unset, `YUI_PLATFORM_KEY`, in the profile's env file or the process environment, sets it; setup stores a new key there as `YUI_PLATFORM_KEY` when neither is set. `platforms.yui.extra.key`, when set, is the one used. With no key set, any `hello` on a loopback `host` is accepted; a `host` reachable from elsewhere is refused until a key is set. A web page outside the YUI app and loopback origins is refused either way |

The YUI app connects to this server when the user picks Hermes Agent on its Connection page. The key
belongs to the gateway: the user prints it with `hermes -p <profile> yui key`
and pastes it into the page, and the app connects once the socket accepts.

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

Run the plugin from the same release as the app. The plugin's `ready` frame names its version, which is the app's, and `hermes plugins list` shows it. When the app is on another release, the connection stays up, and the status label and the Connection page say so.

## Without an agent

A person who runs the commands by hand follows these steps on the computer where Hermes runs, with
`-p <profile>` on each `hermes` command when the gateway runs under a profile:

1. Install the plugin, as above.
2. Run `hermes -p <profile> gateway setup`, choose YUI and answer the port, or run
   `hermes -p <profile> yui setup --port <port>`.
3. Print the key with `hermes -p <profile> yui key`.
4. Start the gateway, or restart it with `hermes -p <profile> gateway restart` when it runs.
5. In YUI, open the Connection page, pick Hermes Agent and paste the key.

The Connection page connects to the preset's address, `http://127.0.0.1:8646`. For another port, use its
**Set it by hand** section to give the address.

## Development

A developer with a checkout can link the folder instead of copying it:

```bash
ln -s "$PWD/integrations/hermes/platform/yui" "<Hermes home>/plugins/yui"
```

## Reaching it from outside the machine

Expose the WebSocket port, and only that port: the gateway's own API server is a separate
service and this transport does not use it. Most tunnels forward WebSocket upgrades on an
ordinary HTTPS route, so `https://<tunnel-host>` as the chat address (Connection, "Set it by hand") is enough. Keep `host` at
`127.0.0.1` with the tunnel connecting locally, and set `key` before the port leaves loopback.

## Not measured

- The output of `hermes gateway restart`, and whether it runs at all from a shell that is not the user's terminal.
- Every command in the skill on Windows.
- A gateway that runs under a named profile.
- `/restart` sent while the app is connected.
