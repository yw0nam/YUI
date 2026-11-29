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
- Replace `18789` with the port that `openclaw config get gateway.port` prints. If it prints `Config path is valid but unset`, the port is 18789.
- Add `--profile <name>` to every `openclaw` command when the gateway runs under a named profile.
- Never run `openclaw gateway auth-token --show` yourself. It prints the token whenever its input and output are a terminal, so in a shell with a terminal attached (a PTY or tmux) the token goes into your transcript. Only the user runs it, in their own terminal.
- You never ask for the gateway token, never print it, and never read the OpenClaw config file for it. Steps marked **User** need the user to run commands in their own terminal and report only what the step asks for.

## 1. Versions, the agent and the tools on this computer

```bash
openclaw --version
openclaw agents list
command -v curl jq
```

**Check:** the version is 2026.11.12 or later. This skill was measured on 2026.11.12; a later version is untested, so tell the user. The list shows `- main (default)` on a fresh install, and for each agent a `Workspace:` line and a `Model:` line. Note both for `<agentId>`: steps 6 and 7 use them. The last command prints a path for `curl` and for `jq`. If `jq` is missing, the user installs it (`brew install jq` on macOS, `apt-get install jq` on Linux), because step 9 runs in the user's terminal and needs it.

The app's model string is `openclaw/<agentId>`.

## 2. Turn on the Responses endpoint

Both HTTP endpoints are off by default. The app uses Responses.

```bash
openclaw config set gateway.http.endpoints.responses.enabled true
```

**Check:** the command prints `Change will apply without restarting the gateway.`, or `No change` when it was already on. A running gateway applies it at the next request (measured). If it prints `Restart the gateway to apply.`, ask the user to stop the gateway and start it again with `openclaw gateway run`, then continue.

Steps 2 to 5 need no restart unless a command prints `Restart the gateway to apply.`.

## 3. Keep the app's tools in the model's tool list

By default a client tool is search-only: the model must find it through `tool_search` first. Measured: 3 to 5 model calls for one turn, and once Tool Search's own error text came back as the reply. `directory` keeps the app's tools in the model's list and leaves the agent's own tools deferred. Measured: one model call.

```bash
openclaw config get tools.toolSearch
openclaw config set tools.toolSearch.mode directory
openclaw config get tools.toolSearch
```

If the first `get` prints `false`, skip the `set`: the app's tools are already in the list (measured). Otherwise the `set` prints `Updated tools.toolSearch.mode. Change will apply without restarting the gateway.` or `No change`.

**Check:** the last `get` prints three lines: `{`, `  "mode": "directory"`, `}`. Or the first `get` printed `false`.

## 4. Turn Code Mode off for the agent

```bash
openclaw config set agents.entries.<agentId>.tools.codeMode false
openclaw config get agents.entries.<agentId>.tools.codeMode
openclaw config get agents.entries.<agentId>.models
```

With Code Mode on, the model writes a program and calls tools from inside it. Measured: with Code Mode on, a turn with one expression cue reached the app. A turn with two cues ran inside one program, and the app received no call.

**Check:** the middle `get` prints `false`. The last `get` prints `Config path is valid but unset` or holds no `codeMode: true`: a per-model `codeMode` outranks the agent's setting (documented in `tools/code-mode/quickstart.md`, Override one model).

## 5. Name the app's tools in any tool allowlist

Each filter level can remove tools. The keys that filter are `tools.allow`, `tools.deny`, `tools.byProvider.<provider>.allow` and `deny`, and the same keys under `agents.entries.<agentId>.tools`. These levels are listed in `tools/multi-agent-sandbox-tools.md`, Tool restrictions. An allowlist that does not name the app's tools removes them (documented). A deny of `"*"` removes them (measured). An allowlist that leaves the model no tool fails every turn with HTTP 500 `internal error` (measured).

The desktop app declares these tools on each request:

- `generate_express`: the expression cue.
- `rate_relation`, `address_character`: relations and speaking to another character.
- `yui_run`: runs YUI's scripted API (desktop app only).
- `body_action`: moves the character's body. Only the main window declares it.

```bash
openclaw config get tools
openclaw config get agents.entries.<agentId>.tools
```

The output is each `tools` object as JSON. A key that is not set prints `Config path is valid but unset:`.

**Check:** no `allow` or `deny` list in either output removes the five names above. If an `allow` list lacks them, show the user that list with the five names added and set it only when they say yes. Set the same key that holds the list (`tools.allow` below is the global one), and use their own names in place of the placeholder. If a `deny` list names any of the five, show the user and remove those names on their yes. A `deny` of `"*"` removes them too: show the user.

```bash
openclaw config set tools.allow '["<the names the user already allows>", "generate_express", "rate_relation", "address_character", "yui_run", "body_action"]'
```

## 6. Check the agent's runtime

Take the agent's model from the `Model:` line of step 1, as `<provider>/<model>`, then read the three places that can name a runtime:

```bash
openclaw config get agents.entries.<agentId>.models
openclaw config get agents.defaults.models
openclaw config get models.providers.<provider>
```

Find the `agentRuntime.id` in this order (documented, `gateway/config-agents/runtime-and-cli-backends.md`): an entry for that exact model in the first two outputs, or the entry in the provider's `models` list whose `id` is `<model>`; else a `"<provider>/*"` entry in the first two, such as `"anthropic/*"`; else the provider's own `agentRuntime`. With no entry, OpenAI models may select `codex` on their own, on an official ChatGPT or Platform Responses route (documented, not measured here).

Three outcomes:

- `codex`, or a CLI backend such as `claude-cli`, is named: tell the user now that the app's tools do not reach the model, so the character replies but never changes expression. Measured once on `codex` with `openai/gpt-6-luna`. The Claude CLI backend was read in OpenClaw 2026.11.12's code and not run: its runner never reads the tools a client declares, and OpenClaw's docs say it does not inject tool calls into the CLI protocol (`gateway/cli-backends.md`).
- `openclaw` is named: the built-in runtime.
- Nothing is named: say so to the user. Measured working with a custom OpenAI-compatible provider and no runtime named.

In the last two cases step 9's final check is the proof.

Step 9 fails on the `codex` runtime, so do not claim expression works there.

**Check:** you told the user which of the three outcomes applies.

## 7. The card and the workspace files

The app sends its character card as `instructions`, and OpenClaw adds it to its system prompt beside the workspace files.

A new workspace also holds `BOOTSTRAP.md`, OpenClaw's first-run introduction. The first reply of a fresh agent carried it. Use the `Workspace:` line from step 1. It shortens the home folder to `~` (or to `$OPENCLAW_HOME` when that is set): replace a leading `~` with `$HOME`, because `~` does not expand inside quotes.

```bash
ls "<workspace>/BOOTSTRAP.md"
```

If the file exists, tell the user what it is and ask whether to rename it. On their yes, rename it. Never delete it:

```bash
mv "<workspace>/BOOTSTRAP.md" "<workspace>/BOOTSTRAP.md.done"
```

**Check:** run the `ls` again: it prints `No such file or directory`. Or the user chose to keep the file.

## 8. Gateway up, checked without the token

The gateway listens on `127.0.0.1:18789` by default. Keep it on loopback. If it is not running, the user starts it in their own terminal with `openclaw gateway run`. It stays in the foreground and is ready 9 to 18 seconds after start (measured; longer with the codex plugin).

```bash
curl -sS http://127.0.0.1:18789/healthz; echo
curl -sS -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:18789/v1/responses -H 'Content-Type: application/json' -d '{}'
```

The second request has an empty body and no token, so it starts no model turn.

**Check:** the first prints `{"ok":true,"status":"live"}`. The second prints `401`: the Responses endpoint is on, and it wants the token. `404` means step 2 did not take effect. `503` in the first seconds after the gateway starts means it is still starting: run it again. With the gateway down, the first prints `curl: (7) Failed to connect to 127.0.0.1 port 18789` and the second prints the same line and `000`. Do not use `/v1/models` for this check: it answers `401` while either HTTP endpoint is on.

## 9. User: the token checks and the final tool check

The user runs these in their own terminal. Do not ask for the token.

The user runs `openclaw gateway auth-token --show` and copies the printed token. If it prints `Refusing to print the Gateway token outside an interactive terminal`, they run it in a plain terminal window. Then they run:

```bash
read -rs TOKEN
export TOKEN
```

`read -rs TOKEN` hides the paste and keeps it out of the shell history. The user pastes the token and presses Enter. Then they check the token and report only the status code. Expected `200`. `401` means the token is wrong: print it again and run `read -rs TOKEN` again.

```bash
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18789/v1/models -H "Authorization: Bearer $TOKEN"
```

Then the final tool check, in the same terminal:

```bash
curl -sS http://127.0.0.1:18789/v1/responses -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{
  "model": "openclaw/<agentId>",
  "tools": [{"type":"function","name":"generate_express","description":"Place an expression cue on the speech around this call. Spoken words never go in the arguments.","parameters":{"type":"object","properties":{"emotion_id":{"type":"string"}},"additionalProperties":false},"strict":false}],
  "input": [{"type":"message","role":"user","content":"Say hello, and call generate_express once with emotion_id happy."}]
}' | jq -c '{status, error, calls: [.output[]? | select(.type=="function_call") | {name, arguments}]}'
```

The first request after a gateway start can fail. Measured once: the gateway log said `ToolAuthorizationError: Gateway requester authority changed`. If `calls` is empty, run it once more. If it is still empty, report the output and go to the symptom table.

**Check:** the user reports the status code from the token check, and whether `calls` holds one `generate_express` entry whose `arguments` contain `emotion_id`.

## 10. Hand-back to the user

Tell the user, in these words:

> The agent side is set up. Now in YUI: right-click the character, choose Settings, and open Connection. Under "Which agent?", pick OpenClaw and paste the gateway token. To print the token again, run `openclaw gateway auth-token --show` in a terminal.
>
> If your agent is not `main`, also set the chat model to `openclaw/<agentId>` under "Set it by hand". If the gateway's port is not 18789, set the address there to `http://127.0.0.1:<port>/v1`.

If step 6 found `codex` or a CLI backend, add that the character will reply but will not change expression on this agent's model.

**Check:** the user reports that the character replied in YUI. If not, go to the symptom table.

## Symptoms

Find the row that matches the output. The step column names the step that owns the fix.

| Symptom | Cause | Step |
| --- | --- | --- |
| `000`, or `curl: (7) Failed to connect` on `127.0.0.1:18789` | The gateway is not running | 8 |
| `401 Unauthorized` | The token is missing or wrong, in YUI or in a check | 9 |
| `404 Not Found`, plain text, on `/v1/responses`, or a `jq` parse error in step 9 (the body was that plain text) | The Responses endpoint is off. `/v1/models` answers 404 only when both HTTP endpoints are off | 2 |
| `400` with ``Invalid `model`. Use `openclaw` or `openclaw/<agentId>`.`` | The model string is not `openclaw` or `openclaw/<agentId>` | 1 |
| `400` with `Unknown agent '<id>'.` | The model string names an agent that does not exist | 1 |
| `500` with `internal error` | A tool allowlist leaves the model no callable tool. The gateway log says `No callable tools remain after resolving explicit tool allowlist` | 5 |
| `500` with `internal error` on the `codex` runtime | `tools.exec.mode` is `deny`. The gateway log says `Codex app-server local execution is unavailable because effective tools.exec.mode=deny`. With the user's yes, set `tools.exec.mode` to `ask` (measured as working) | none |
| `503` with `Plugin runtime is starting` | The gateway started a few seconds ago | 8 (run the check again) |
| `408` with `upstream provider timeout` after about 88 s, or a stream that ends in `response.failed` with the same message | The model's provider refused the connection (`ECONNREFUSED`). Fix the provider, outside this skill, then retry | none |
| A reply takes 3 to 5 model calls, or contains Tool Search's error text | Tool Search is at its default | 3 |
| The character speaks but never changes expression, and `calls` is empty in step 9 | Tool Search default (step 3), Code Mode on (step 4), a tool allowlist without the app's tools (step 5), or the `codex` or CLI runtime (step 6) | 3, 4, 5 or 6 |
| The first reply introduces OpenClaw or asks for a name | `BOOTSTRAP.md` is still in the workspace | 7 |
