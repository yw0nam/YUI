---
name: yui-openclaw-setup
description: "Connect an OpenClaw agent to the YUI desktop app as its chat backend, or repair that connection. Triggers on a first setup of YUI with OpenClaw, connection refused on port 18789, a 401, 404, 400, 408 or 500 from the gateway, a reply that takes several model calls, a character that replies but never changes expression, or a first reply that introduces OpenClaw."
license: PolyForm-Noncommercial-1.0.0
---

# YUI on OpenClaw

Connects one OpenClaw agent to the YUI desktop app over the gateway's OpenAI-compatible Responses endpoint. The app is a released build. Nothing here needs a copy of the YUI repository, and no step reads or builds one.

Run the steps in order. Each ends on a **Check**: a command and its expected output. When a check fails, stop and report the output to the user, then find the cause in the [symptom table](#symptoms).

Conventions:

- Replace `<agentId>` with the agent the character runs as. Use the id the user names, or `main`.
- Add `--profile <name>` to every `openclaw` command when the gateway runs under a named profile.
- Steps marked **User** need the gateway token. You never ask for the token, never print it, and never read the OpenClaw config file for it. The user runs those commands in their own terminal and reports only what the step asks for.

## 1. Versions and the agent

```bash
openclaw --version
openclaw agents list
command -v curl jq
```

**Check:** the version is 2026.11.12 or later. This skill was measured on 2026.11.12. A later version is untested: tell the user. The list shows `<agentId>`; a fresh install shows `- main (default)`. The last command prints two paths, one for `curl` and one for `jq`.

## 2. Turn on the Responses endpoint

Both HTTP endpoints are off by default. The app uses Responses.

```bash
openclaw config set gateway.http.endpoints.responses.enabled true
```

**Check:** the command prints `Change will apply without restarting the gateway`, or `No change` when it was already on. A running gateway applies this at the next request. Steps 2 to 5 need no restart.

## 3. Keep the app's tools in the model's tool list

```bash
openclaw config set tools.toolSearch.mode directory
openclaw config get tools.toolSearch
```

By default a client tool is search-only: the model must find it through `tool_search` first. Measured: 3 to 5 model calls for one turn, and once Tool Search's own error text came back as the reply. `directory` keeps the app's tools in the model's list and leaves the agent's own tools deferred. Measured: one model call.

**Check:** the `set` prints `Updated tools.toolSearch.mode. Change will apply without restarting the gateway.`, and the `get` prints `{"mode":"directory"}`.

## 4. Turn Code Mode off for the agent

```bash
openclaw config set agents.entries.<agentId>.tools.codeMode false
openclaw config get agents.entries.<agentId>.tools.codeMode
```

With Code Mode on, the model writes a program and calls tools from inside it. Calls made inside a program never reach the app: measured, a turn with two expression cues ran to the end and the app received no call.

**Check:** the `get` command prints `false`.

## 5. Name the app's tools in any tool allowlist

The desktop app declares these tools on each request. Measured with a tool allowlist: a list that does not name them removes them from the model.

- `generate_express`: the expression cue.
- `rate_relation`, `address_character`: relations and speaking to another character.
- `yui_run`: runs YUI's scripted API.
- `body_action`: moves the character's body.

A `tools.deny` of `"*"` removes them too. An allowlist that leaves the model no tool fails every turn with HTTP 500 `internal error`; the gateway log says `No callable tools remain after resolving explicit tool allowlist`.

```bash
openclaw config get tools
```

The output is the `tools` object as JSON. A key that is not set prints `Config path is valid but unset:`.

**Check:** the output has no `allow` list, or its `allow` list names all five tools above (`generate_express`, `rate_relation`, `address_character`, `yui_run`, `body_action`). A `deny` list that names any of them must drop those names. To fix a list, set it again with every name it needed plus the five above, for example:

```bash
openclaw config set tools.allow '["generate_express","rate_relation","address_character","yui_run","body_action"]'
```

## 6. Check the agent's runtime

```bash
openclaw config get agents.defaults.model.primary
openclaw config get agents.defaults.models
```

Find the entry for the agent's model in the models map. Two cases:

- The entry is `{}`, or has no `agentRuntime` field: the default runtime. Measured with a local OpenAI-compatible model.
- The entry has `"agentRuntime": {"id": "codex"}`: the Codex runtime, used with a ChatGPT or Codex subscription. Measured once, with `openai/gpt-6-luna`: the app's tools are not handed to the model. The character replies but receives no expression cue. Tell the user this before the hand-back, because the final check in step 9 fails on this runtime.

If the agent has its own model entry under `agents.entries.<agentId>`, check that too. A per-agent runtime override was not measured.

If the agent's model runs through a CLI backend such as Claude CLI (`"agentRuntime": {"id": "claude-cli"}`), tell the user the same thing. Read in OpenClaw 2026.11.12's code and not run: that backend never reads the tools a client declares, so they are dropped without an error.

**Check:** you can name the runtime of the agent's model: default, `codex`, or a CLI backend. The app's tools reach the model only on the default runtime.

## 7. The card and the workspace files

The app sends its character card as `instructions`, and OpenClaw adds it to its system prompt beside the workspace files. Bring `SOUL.md` and `IDENTITY.md` in line with the card.

A new workspace also holds `BOOTSTRAP.md`, OpenClaw's first-run introduction. The first reply of a fresh agent carried it. If the file exists, finish the steps it describes or ask the user before you remove it.

```bash
ls "$(openclaw config get agents.defaults.workspace)/BOOTSTRAP.md"
```

**Check:** prints `No such file or directory`. If the agent sets its own workspace, use `agents.entries.<agentId>.workspace` in place of `agents.defaults.workspace`.

## 8. Gateway up, checked without the token

The gateway listens on `127.0.0.1:18789` by default. Keep it on loopback. If it is not running, the user starts it in their terminal with `openclaw gateway run`. It stays in the foreground and is ready about 9 seconds after start.

```bash
curl -s http://127.0.0.1:18789/healthz; echo
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:18789/v1/responses -H 'Content-Type: application/json' -d '{}'
```

The second request has an empty body and no token, so it starts no model turn.

**Check:** the first prints `{"ok":true,"status":"live"}`. The second prints `401`: the Responses endpoint is on, and it wants the token. `404` means step 2 did not take effect. `503` in the first seconds after the gateway starts means it is still starting: run it again. `Connection refused` means the gateway is not running. Do not use `/v1/models` for this check: it answers `401` while either HTTP endpoint is on.

## 9. User: the token checks and the final tool check

The user runs these in their own terminal. Do not ask for the token.

First the user prints the token. This command works only in an interactive terminal. Run from a script or by an agent it prints `Refusing to print the Gateway token outside an interactive terminal` and exits with 1:

```bash
openclaw gateway auth-token --show
```

Then the user sets `TOKEN` to the printed value and checks the token:

```bash
export TOKEN='<the value printed above>'
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18789/v1/models -H "Authorization: Bearer $TOKEN"
```

The user reports the status code only. Expected `200`. `401` means the token is wrong: print it again and set `TOKEN` again.

Then the final tool check, in the same terminal:

```bash
curl -s http://127.0.0.1:18789/v1/responses -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{
  "model": "openclaw/<agentId>",
  "tools": [{"type":"function","name":"generate_express","description":"Place an expression cue on the speech around this call. Spoken words never go in the arguments.","parameters":{"type":"object","properties":{"emotion_id":{"type":"string"}},"additionalProperties":false},"strict":false}],
  "input": [{"type":"message","role":"user","content":"Say hello, and call generate_express once with emotion_id happy."}]
}' | jq -c '[.output[] | select(.type=="function_call") | {name, arguments}]'
```

**Check:** the output holds one `generate_express` entry whose `arguments` contain `emotion_id`. If the list is empty, the user runs the command once more: measured, the first run after a gateway start came back empty and the second held the call. If it is still empty, report the result and go to the symptom table. The user reports whether a `function_call` came back.

## 10. Hand-back to the user

Tell the user, in these words:

> The agent side is set up. Now in YUI: right-click the character, choose Settings, and open Connection. Pick OpenClaw as the provider and paste the gateway token. To print the token again, run `openclaw gateway auth-token --show` in a terminal.
>
> If your agent is not `main`, also set the chat model to `openclaw/<agentId>` under "Set it by hand".

If step 6 found the Codex runtime, add that the character will reply but will not change expression on this agent's model.

**Check:** the user reports that the character replied in YUI. If not, go to the symptom table.

## Symptoms

Find the row that matches the output. The step column names the step that owns the fix.

| Symptom | Cause | Step |
| --- | --- | --- |
| `Connection refused` on `127.0.0.1:18789` | The gateway is not running | 8 |
| `401 Unauthorized` | The token is missing or wrong, in YUI or in a check | 9 |
| `404 Not Found`, plain text, on `/v1/models` or `/v1/responses` | The Responses endpoint is off | 2 |
| `400` with `Unknown agent '<id>'.` | The model string names an agent that does not exist | 1 (`openclaw/<agentId>`) |
| `500` with `internal error` | A tool allowlist leaves the model no callable tool | 5 |
| `408` with `upstream provider timeout` after about 88 s, or a stream that ends in `response.failed` with the same message | The model's provider refused the connection (`ECONNREFUSED`). Fix the provider, outside this skill, then retry | none |
| A reply takes 3 to 5 model calls, or contains Tool Search's error text | Tool Search is at its default | 3 |
| The character speaks but never changes expression, and the tool list in step 9 is empty | Tool Search default (step 3), Code Mode on (step 4), a tool allowlist without the app's tools (step 5), or a runtime that does not hand over the app's tools: Codex or a CLI backend (step 6) | 3, 4, 5 or 6 |
| `503` with `Plugin runtime is starting` | The gateway started a few seconds ago | 8 (run the check again) |
| The first reply introduces OpenClaw or asks for a name | `BOOTSTRAP.md` is still in the workspace | 7 |
