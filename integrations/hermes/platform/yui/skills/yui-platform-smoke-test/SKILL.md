---
name: yui-platform-smoke-test
description: "Smoke-test the yui platform plugin from a YUI checkout on a live Hermes gateway run in a temporary Hermes home of its own, leaving the host's Hermes home and every other profile untouched. Use when a plugin change needs runtime evidence for its PR, or to check that two clients each keep their own generate_express vocabulary."
---

# yui platform smoke test

Runs the plugin at `integrations/hermes/platform/yui/` from the checkout under test inside a temporary
Hermes home, drives two WebSocket clients through [`smoke.py`](smoke.py), and removes the home.

The home is bare: it carries only the model block and the yui platform configuration, so the test
reaches no chat platform, memory provider or MCP server of the host's real profiles. Its gateway
runs under its own `HERMES_HOME`, so its cron ticker visits only the home's default profile.

Run the steps in order. Each ends with a check; when one fails, stop there and report it. Replace
`$YUI` with the absolute path of the checkout under test, `<home>` with the path printed in step 2,
`<port>` with the port and `<key>` with any throwaway string.

## 1. Pick a free port

```bash
lsof -iTCP:<port> -sTCP:LISTEN -P
```

Check: prints nothing. A tunnel or a running gateway often holds `8646`, and a gateway whose port
is taken starts without its socket.

## 2. Make the home

```bash
cd $YUI/integrations/hermes/platform/yui
uv run python skills/yui-platform-smoke-test/make_home.py --port <port> --key <key>
```

The script reads the host's Hermes install directory, its committed venv Python, `model.default` and
`model.provider`, then prints the new home's path. Use `<home>/hermes` for every Hermes command on
this home, never the bare `hermes`: the wrapper sets `HERMES_HOME`, `HERMES_INSTALL_STATE_DIR` and
`PYTHONPATH`, so the gateway runs the host's Python against the checkout and starts in seconds.

The home holds:

- `config.yaml`: the model, `plugins.enabled: [yui]`, `platforms.yui` with host `127.0.0.1`, port and
  key, `platform_toolsets` for `yui` and `cron` as `[yui, no_mcp]`, and
  `display.platforms.yui.show_reasoning: false`
- `plugins/yui`: a link to this checkout's plugin folder
- `auth.json`: a link to `~/.hermes/auth.json`
- `install-state/`: an empty folder
- `hermes`: the wrapper script

`yui` is the only toolset the model needs to place cues, and `no_mcp` excludes MCP tools from the
turn. A scheduled job takes its toolsets from `platform_toolsets.cron`. A home meant to use skills
adds the `skills` toolset to `platform_toolsets.yui`.

The `auth.json` link shares the host's OAuth grant with the home; Hermes treats a linked store as
the root store, so the grant stays valid. For a custom provider, add its `model:` block in
`<home>/config.yaml` by hand with an env reference for the key, such as
`api_key: "${PROVIDER_API_KEY}"`; keep the key itself out of the file.

Check: the command prints one line, `<home>`; `ls -l <home>` lists `config.yaml`, `hermes`,
`install-state`, `plugins` and `auth.json`; and `<home>/hermes --version` prints the install
directory.

## 3. Start the gateway

Start it in the background:

```bash
<home>/hermes gateway run
```

If a host gateway is already running and this one does not start beside it, stop and report the
message it printed.

Check: `<home>/logs/agent.log` contains both `accepting clients on ws://127.0.0.1:<port>/ws` and a
later `Turn machinery warmed in ...` line, and the cron line
`Multiplex cron scheduler started for 1 profile(s): ['default']`. The smoke script waits for the warm
line before opening clients. `could not bind` in that log means step 1's port is taken.

## 4. Run the smoke test

```bash
cd $YUI/integrations/hermes/platform/yui
uv run python skills/yui-platform-smoke-test/smoke.py --home <home> --port <port> --key <key>
```

Client A publishes `motion_ids: [laugh, dance]`, client B `[laugh]`, both connect before
any turn, and the turns run A, B, A. Both publish the same `voice_schema` (the Irodori v5
`tags` / `scope` / `style_caption` shape), with `voice_spec_id` `smoke-1`; a cue may carry a
`voice` of that shape. Each turn takes a model call; the run needs a minute or more.

The script reads `<home>/logs/agent.log` written during the run. It fails when a turn ends without a
`render`, when the last `schema declared` or `address_character` declaration before a turn's
`response ready` line does not name that turn's chat (with its motion count for the schema), or
when a gate logs `dropped input`.

After the turns the script creates a job due in one minute through `<home>/hermes`; the gateway's
ticker starts it as it starts a character's job. The home chat's client gets an `address_character`
call and answers `ok`, then the same client gets a `render` carrying `yui-smoke-job-ok` and its
`turn_end`; the other client gets no call.

A passing run takes under two minutes from the job's creation to the reply; a failing run waits
`--timeout` plus 120 s.

Check: the last line is `PASS`. For PR evidence, keep the printed cues and the `yui:` lines of
`<home>/logs/agent.log`.

## 5. Tear down

```bash
<home>/hermes gateway stop
rm -rf <home>
```

Removing the home removes the links it holds, never their targets.

Check: `lsof -iTCP:<port> -sTCP:LISTEN -P` prints nothing, `<home>` is gone, and
`ls ~/.hermes/auth.json` prints the path.
