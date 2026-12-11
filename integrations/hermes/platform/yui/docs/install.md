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

After the install the skill sets the platform with `hermes config set`. The keys it writes:

```bash
hermes config set platforms.yui.enabled true
hermes config set platforms.yui.extra.host 127.0.0.1
hermes config set platforms.yui.extra.port 8646
hermes config set platform_toolsets.yui '["hermes-cli","delegation","skills","yui"]'
hermes config set display.platforms.yui.show_reasoning false
```

The skill keeps the key the gateway has and creates one only when the gateway has none, as its
step 2 describes. It never prints the key.

`hermes config set` replaces a list. Read `hermes config get platform_toolsets.yui` first and keep
the entries it prints. After these commands the user restarts the gateway: `/restart` in a gateway
chat, or `hermes gateway restart` in their own terminal.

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
| `key` | unset | Key the `hello` frame must carry. `YUI_PLATFORM_KEY`, in the profile's env file or the process environment, sets it when this key is unset. With no key set, any `hello` on a loopback `host` is accepted; a `host` reachable from elsewhere is refused until a key is set |

The YUI app connects to this server when the user picks Hermes Agent on its Connection page. The key
belongs to the gateway: the user prints it with `hermes config get --raw platforms.yui.extra.key`
and pastes it into the page, and the app connects once the socket accepts.

One display setting is required for a voice client, under `display.platforms.yui`: set
`show_reasoning: false`, because with it on the gateway prepends the reasoning to the reply text
and the reasoning gets spoken.

```yaml
display:
  platforms:
    yui:
      show_reasoning: false
```

The runtime footer is off by default, and its switch is global to the gateway at
`display.runtime_footer.enabled`. Turned on, the footer is concatenated into the reply text, so
the model name and working directory get spoken. Leave it off.

The live reasoning stream is a separate switch, off by default and global to the gateway:

```yaml
plugins:
  stream_reasoning_deltas: true
```

With it on the client receives the reasoning as it is written, and the `render` frame carries the
streamed text.

Run the plugin from the same release as the app: the frames carry no version field. The plugin's version is the app's, and `hermes plugins list` shows it.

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
