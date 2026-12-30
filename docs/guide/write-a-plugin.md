---
description: "Write a YUI plugin: one folder with a manifest and, optionally, MCP servers and skills."
---

# Write a plugin

A plugin is one folder holding a manifest plus, optionally, MCP servers and skills. YUI runs each server. The brain reaches its tools with `yui.plugins.call` inside `yui_run`, and its skills with `help("plugin:<name>")`.

To build one with a coding agent, paste this line:

```text
Build a YUI plugin that <what it should do>, following https://raw.githubusercontent.com/yw0nam/YUI/main/coding-agents/yui-dev/skills/yui-plugin/SKILL.md
```

```mermaid
flowchart LR
  folder["my-plugin/"] --> manifest[".claude-plugin/plugin.json"]
  folder --> mcp[".mcp.json"]
  folder --> server["bin/my-plugin"]
  folder --> skills["skills/greet/SKILL.md"]
  mcp --> host["YUI MCP host"]
  host -->|"starts"| server
  brain["Brain"] -->|"yui_run"| host
```

The work takes four steps:

1. [Lay out the folder](#layout)
2. [Write the server](#servers)
3. [Declare tools and skills](#tools-and-skills)
4. [Test it locally](#test-locally)

## Smallest plugin

This plugin has one server and one tool, `greet`. Copy the three files into a folder named `hello-plugin/`. The server follows the [stdio fixture the host tests use](https://github.com/yw0nam/YUI/tree/main/src-tauri/fixtures/mcp-test-plugin), with the stdlib only. It needs `python3` on the server's PATH ([Servers](#servers)). Where `python3` is not on the PATH, use `python`.

**`.claude-plugin/plugin.json`**

```json
{
  "name": "hello-plugin",
  "version": "0.1.0",
  "description": "Greets a name the character is given."
}
```

**`.mcp.json`**

```json
{
  "mcpServers": {
    "hello-plugin": {
      "command": "python3",
      "args": ["${CLAUDE_PLUGIN_ROOT}/server.py"]
    }
  }
}
```

**`server.py`**

```python
"""A minimal YUI plugin server: newline-delimited JSON-RPC over stdio, stdlib only."""

import json
import sys

TOOLS = [
    {
        "name": "greet",
        "description": "Returns a greeting for a name.",
        "inputSchema": {
            "type": "object",
            "properties": {"name": {"type": "string"}},
            "required": ["name"],
        },
        "_meta": {"io.github.yw0nam.yui/summary": "Greet someone by name."},
    }
]


def send(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


for line in sys.stdin:
    message = json.loads(line)
    method = message.get("method")
    request_id = message.get("id")
    if method == "initialize":
        send({
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {
                "protocolVersion": "2025-11-25",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "hello-plugin", "version": "0.1.0"},
            },
        })
    elif method == "tools/list":
        send({"jsonrpc": "2.0", "id": request_id, "result": {"tools": TOOLS}})
    elif method == "tools/call":
        arguments = message.get("params", {}).get("arguments", {})
        text = f"Hello, {arguments.get('name', 'there')}!"
        send({
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {"content": [{"type": "text", "text": text}], "isError": False},
        })
    elif request_id is not None:
        send({"jsonrpc": "2.0", "id": request_id, "error": {"code": -32601, "message": "method not found"}})
```

The `_meta` summary is the line the `yui_run` description lists for `greet` ([Tools and skills](#tools-and-skills)). The server writes only protocol messages to stdout, as [Servers](#servers) requires.

## Layout

`bin/` holds a built server, though a server written in another language can sit wherever its `command` points.

YUI reads three fields of `plugin.json` and ignores the rest:

| Field | YUI uses it for |
|---|---|
| `name` | The plugin id: the catalog id, the log file name, and the name in every error. Lowercase letters, digits and `-`, starting with a letter or digit. |
| `version` | The version beside the plugin, and the one compared with the catalog to decide an update. |
| `description` | The line under the plugin's name in the **Plugins** group. |

```json
{
  "name": "my-plugin",
  "version": "0.1.0",
  "description": "One line on what the plugin lets a character do."
}
```

## Servers

`.mcp.json` names each server under `mcpServers`, with `command` required and `args` and `env` optional. YUI starts and lists them in key order.

```json
{
  "mcpServers": {
    "my-plugin": {
      "command": "${CLAUDE_PLUGIN_ROOT}/bin/my-plugin",
      "args": ["--stdio"],
      "env": { "MY_PLUGIN_DATA": "${CLAUDE_PLUGIN_DATA}" }
    }
  }
}
```

YUI starts `command` with `args` as argv and no shell, so an argument reaches the server as written. It replaces `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` in `command`, every argument and every `env` value.

A `command` with no path separator, such as `npx` or `uvx`, is looked up on the server's PATH, and fails to start when not found. On Windows the lookup also tries each `PATHEXT` extension, so `npx` finds `npx.cmd`, which runs through `cmd.exe`.

The server gets two folders:

- ROOT is the plugin folder, also the working directory.
- DATA is the plugin's data folder. YUI creates it before the start and deletes it when the plugin is removed.

The server inherits YUI's environment, with `env` applied over it.

On macOS the server's PATH is the one the user's login shell sets, so a command is found when the shell configuration puts its folder on PATH. When the login shell gives no PATH within 10 s, the server keeps YUI's own, and the next plugin start reads it again. A `PATH` in `env` replaces either.

The login shell YUI starts to read PATH has `YUI_RESOLVING_ENVIRONMENT=1` set, so shell configuration can test it to skip work that should not run at each YUI start, such as opening a tunnel, while it still sets PATH.

| What YUI expects | What happens |
|---|---|
| `initialize` and `tools/list` answer within 30 s together | Otherwise the server shows **Unavailable** and names the step where it stopped. |
| A server that ends on its own | It shows **Exited** with **Restart**; the next app start runs it again. |
| A stop | YUI closes the connection, waits up to 1 s, then kills the server and every process it started. |
| The app killed without quitting | Every process the server started ends: with the app on Windows, at the next app start on macOS. |
| stdout | The MCP channel, and nothing else. |
| stderr | Each line goes to the plugin log, prefixed `[<server>] ` and cut at 2000 bytes. |

On Windows, a process started with `CREATE_BREAKAWAY_FROM_JOB` leaves the tree and outlives a stop.

## Tools and skills

A tool name held by a built-in client tool or by an already enabled plugin is hidden, though the later plugin still runs ([Plugins](./plugins.md)).

#### Reserved names

These names belong to declared client tools: `address_character`, `body_action`, `generate_express`, `rate_relation`, `set_mood`, `show_artifact`, `yui_look_screen`, `yui_run`, `yui_read_file`, `yui_write_file`, `yui_edit_file`, `yui_search_files` and `yui_exec`. A plugin tool may take any other name. The skill name `add-plugin` is reserved for the built-in skill ([Client Tools § Which names resolve](../reference/client-tools.md#which-names-resolve)).

| `_meta` key | Where | What it does |
|---|---|---|
| `io.github.yw0nam.yui/summary` | the tool's `_meta` in `tools/list` | The one-line summary the `yui_run` description lists for the tool ([Client Tools § The lists in the descriptions](../reference/client-tools.md#the-lists-in-the-descriptions)). |
| `io.github.yw0nam.yui/wait_ms` | the tool's `_meta` in `tools/list` | How long the host waits for one call ([Client Tools](../reference/client-tools.md#waits-and-cancel)). |
| `io.github.yw0nam.yui/preset` | the request `_meta` of every `tools/call` | The preset id of the calling character, so a tool keeps one state per character. |

A summary names its subject in the words a user says, such as a product or game name: a backend agent's tool search matches those words.

A tool that rejects an input, such as an unknown path or a missing field, says so in its result and names the skill that lists valid input, `help("plugin:<skill>")`.

YUI checks `arguments` against the tool's `inputSchema` before it sends a call, and it sends no `arguments` field when that object is empty. It also sends `notifications/cancelled` when a wait has passed or a turn stops ([Client Tools](../reference/client-tools.md)).

### Skills

A skill is `skills/<folder>/SKILL.md`, one level deep. Its frontmatter sits between `---` lines:

```markdown
---
name: greet
description: Greets the user in one line.
---
```

| Field | Rule |
|---|---|
| `description` | Required. A skill without one is skipped, with a warning in the app log. |
| `name` | Optional; the folder name when absent. `help("plugin:<name>")` and the `yui_run` description use it. |
| `argument-hint` | Optional. Plain words shown after the command in the `/` list, such as `what to add`. |
| `disable-model-invocation` | Optional. `true` leaves the skill out of the `yui_run` description; the user can still run it from `/`. |
| `user-invocable` | Optional. `false` leaves the skill out of the `/` list. |

`help("plugin:<name>")` returns the text after the frontmatter. `help("plugin:<name>/<file>.md")` returns a `.md` file of the skill folder the same way. A skill the model may read is named in `skills` on each of the plugin's tools in `yui.plugins.list()` and `describe()`, so an agent finds it from the tool.

The path is a file name, or a folder and a file name. Each part uses only letters, digits, `.`, `_` and `-`, and is not `.` or `..`. The folder and the file are not symlinks, and the file is UTF-8 text of at most 256 KiB. Any other path answers `error: invalid skill file: <name>/<path>`.

In served text, an inline link without a title, `[text](<file>.md)`, becomes `[text](help("plugin:<name>/<file>.md"))` when its target, read from the linking file's folder, meets the path rules and the size limit above. Other links, image targets, escaped targets and code stay as written.

The body is read on each call. The frontmatter is read at turn-on, so after a frontmatter edit, turn the plugin off and on again.

### Run a skill from the text input

The user runs a skill by typing `/<plugin id>:<skill name>` in the text input, then the rest of the message. The turn carries the whole body, with each `$ARGUMENTS` replaced by the typed text, or `ARGUMENTS: <text>` appended when the body has none ([Client context](../reference/client-context.md#skill-command)). A skill whose name holds `/` or `:` gets no command.

## Send signals

A server can hand the character a signal group without a tool call. It sends one notification, with no `id`, whose method is `notifications/io.github.yw0nam.yui/signals`:

```json
{"jsonrpc": "2.0", "method": "notifications/io.github.yw0nam.yui/signals",
 "params": {"signals": [{"kind": "build_done"}],
            "envelope": {"source": "my-plugin", "event_type": "build_done", "delivery": "urgent",
                         "event_id": "build-42", "occurred_at": 1787449000000}}}
```

`params` is the `POST /signals` body ([Signals ingress](../reference/signals-ingress.md#from-a-plugin)): a `signals` array and an `envelope`. Each item stays within 16 KiB; the 64 KiB body limit belongs to the HTTP route only.

An MCP server shared across hosts checks `capabilities.extensions["io.github.yw0nam.yui/signals"]` on each connection ([Signals ingress](../reference/signals-ingress.md#from-a-plugin)).

The group goes to the main window's character and becomes a turn under the usual delivery rules. The **Signals from other programs** switch does not gate it: turning the plugin on is the consent.

When the news goes out of date before she mentions it, send `notifications/io.github.yw0nam.yui/signals/updated` with the same `event_id` and the items that remain, or `[]` to take it back ([Update a sent group](../reference/signals-ingress.md#update-a-sent-group)).

- Send after the client's `notifications/initialized`. A notification sent before the handshake completes is dropped.
- A notification sent before the main window listens, early in app start, is lost.
- A notification that arrives after the plugin is turned off is dropped.
- A notification whose `params` is absent, `null`, or an object that breaks a rule adds a `signals refused: <reason>` line to the plugin log. Scalar or array `params` are refused while the frame is decoded, before that check, and leave no line.

## Plugins an agent writes

A character's agent can write a plugin with the built-in `add-plugin` skill and pass it to `yui.plugins.add`. Its `files` map holds the plugin's paths and text, and each path has at most 4 parts of letters, digits, `.`, `_` and `-`. The user sees the launch command and the files on a Plugin request before Allow ([Plugins](./plugins.md#added-by-an-agent)).

A skill in `files` is `skills/<dir>/SKILL.md`. `<dir>` is 1 to 64 lowercase letters, digits and `-`, with no leading or trailing `-` and no `--`.

A `<dir>` or `name` that breaks either rule makes `add` answer `invalid files: <path>: …` (`src-tauri/src/mcp_host/agent/spec.rs`). A frontmatter `name`, when present, equals `<dir>`. Sibling documents of the skill are served from its folder, one or two parts deep, as in [Tools and skills](#tools-and-skills).

## Test locally

1. Run the app (`pnpm tauri dev`, or a release build).
2. Right-click the character, choose **More**, then **Settings**, and open **Connection**. The **Plugins** group shows once a chat connection is set or a plugin is installed.
3. Open the **Add a plugin** row and choose **Add from folder…**.
4. Turn the plugin on, then choose **Allow** once.

The approval holds for that folder path while its files change. A different path asks again.

After you change `plugin.json`, `.mcp.json` or a skill's frontmatter, turn the plugin off and on.

**Retry** and **Restart** start the server process again from the `.mcp.json` entry read at turn-on, so they pick up rebuilt server code but not a manifest change.

While a server is running, neither button appears.

To list a server's tools without YUI, run the MCP Inspector in its CLI mode: `npx @modelcontextprotocol/inspector --cli <server command> --method tools/list`, for example `npx @modelcontextprotocol/inspector --cli python3 /path/to/hello-plugin/server.py --method tools/list`. Without `--cli` the Inspector opens its web page.

## Tips

- Start from [the test fixture](https://github.com/yw0nam/YUI/tree/main/src-tauri/fixtures/mcp-test-plugin): one server, one tool with `_meta`, and one skill.
- [plugins/browser](https://github.com/yw0nam/YUI/blob/main/plugins/browser/README.md) is a worked plugin with one tool.
- A server that the backend agent connects to itself is Backend-attached, so you configure it in that agent rather than in the plugin folder.

## Go deeper

- [Client Tools](../reference/client-tools.md): `yui_run`, the yui API, arguments, waits and consent.
- [Client Tools § The lists in the descriptions](../reference/client-tools.md#the-lists-in-the-descriptions): what the `yui_run` description carries of a plugin's tools and skills.

To share it with other users, see [Contribute a plugin](./contribute-a-plugin.md).
