# Install

[`skills/yui-platform-install/SKILL.md`](../skills/yui-platform-install/SKILL.md) walks a host through
the whole install, one checked step at a time. The rest of this section is the reference the skill
draws on.

The plugin needs Hermes Agent v0.23.2 or later.

The gateway loads plugins from the `plugins/` folder of the Hermes home. `hermes config path` prints
the config file of the home, and its folder is the Hermes home; `hermes -p <profile> config path`
gives a profile's. The setup skill copies the plugin from the release tag that matches the app into
`<Hermes home>/plugins/yui`. The directory name is the plugin id, so the copy is named `yui`.

## Enable

The skill enables the plugin, then sets the platform with `hermes config set`, which writes the
profile's config when `-p <profile>` is given:

```bash
hermes -p <profile> plugins enable yui --no-allow-tool-override
hermes -p <profile> config set platforms.yui.enabled true
hermes -p <profile> config set platforms.yui.extra.host 127.0.0.1
hermes -p <profile> config set platforms.yui.extra.port 8646
hermes -p <profile> config set platforms.yui.extra.key "<the key from the setup prompt>"
hermes -p <profile> config set platform_toolsets.yui '["hermes-cli","delegation","skills","yui"]'
hermes -p <profile> config set display.platforms.yui.show_reasoning false
```

`config set platform_toolsets.yui` replaces the whole list, so the skill first reads the list with
`hermes config get platform_toolsets.yui` and keeps every entry already there.

`platform_toolsets.yui` has to be listed: without it the platform falls back to a default toolset
and the model never sees `generate_express`. The `yui` toolset is this plugin's own; `hermes-cli`
carries the general tools, `delegation` carries `delegate_task`, and `skills` lets the model read
skills.

MCP servers reach the platform through the same list. With no MCP server named the platform gets
every enabled one, with any named it gets only those, and `no_mcp` gives it none. Name the MCP servers the character uses there, or add `no_mcp` when it uses none.
The yui platform carries `generate_express` itself.

On Hermes, expression cues arrive on the push transport only; Chat Completions and Responses carry none, because the Hermes API server does not pass a request's tools to its model.

| Key | Default | Meaning |
|---|---|---|
| `host` | `127.0.0.1` | Bind address of the WebSocket server |
| `port` | `8646` | Port of the WebSocket server |
| `key` | unset | Key the `hello` frame must carry. `YUI_PLATFORM_KEY` sets it from the environment. With no key set, any `hello` on a loopback `host` is accepted; a `host` reachable from elsewhere is refused until a key is set |

Set `chat_api: "push"` in the client and point `chat_base_url` at this server. A
`chat_base_url` of `https://host:8646` gives `wss://host:8646/ws`.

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

Run the plugin from the same release as the app: the frames carry no version field.

## Development

A developer with a checkout can link the folder instead of copying it:

```bash
ln -s "$PWD/integrations/hermes/platform/yui" "<Hermes home>/plugins/yui"
```

## Reaching it from outside the machine

Expose the WebSocket port, and only that port: the gateway's own API server is a separate
service and this transport does not use it. Most tunnels forward WebSocket upgrades on an
ordinary HTTPS route, so `https://<tunnel-host>` as `chat_base_url` is enough. Keep `host` at
`127.0.0.1` with the tunnel connecting locally, and set `key` before the port leaves loopback.
