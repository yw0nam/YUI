# Place an agent profile on OpenClaw

This page places an agent profile built by [`skills/yui-profile-build`](../../../skills/yui-profile-build/SKILL.md) on OpenClaw. `<id>` is the agent profile's name, which the builder wrote down. `<workspace>` and `<agent dir>` are the two paths `openclaw agents list` prints on the agent's row: the persona and the skills live in `<workspace>`, the agent's session store in `<agent dir>`. `<provider>/<model>` is the model the character runs on, such as `anthropic/claude-sonnet-5-5`. `<YUI checkout>` is the folder of this repository on the computer you run the commands on. Run the commands from the folder that holds the built `<id>` folder.

Steps 1, 2 and 6 write OpenClaw's config. An agent with a shell on the gateway's computer runs the `openclaw` command each step gives. An agent running inside OpenClaw uses its `openclaw` tool instead: `create_agent` with `agentId`, `name` and `workspace` in step 1; `config_set` with the same path and value in step 2; and in step 6 a `config_set` of `bindings` that carries the new entry with the ones already there, because it replaces the whole list. Each waits for the user to approve it ("Allow once"). That tool route comes from OpenClaw's source, not from a run.

Every `openclaw` command here was run on OpenClaw 2026.11.12, step 1's with its workspace under another state folder.

## 1. Create the OpenClaw agent (config write)

```bash
openclaw agents add <id> --workspace ~/.openclaw/workspace-<id> --non-interactive
```

The command creates the agent, its workspace and its state folder. The workspace starts with the stock `AGENTS.md`, `SOUL.md`, `IDENTITY.md`, `USER.md` and `BOOTSTRAP.md`. `--workspace` takes any folder on the gateway's computer and creates it, with its parents; `~/.openclaw/workspace-<id>` matches the default state folder, and a gateway with another one takes a workspace beside it.

`--bind`, `--role` and `--agent-dir` need the gateway stopped, so this page binds in step 6. A character that goes on an agent that already exists skips this step and takes `<workspace>` and `<agent dir>` from that agent's row.

Check: `openclaw agents list` prints a row for `<id>` with a Workspace and an Agent dir. A list that holds `main` alone means the agent is not there.

## 2. Set the agent's model (optional; config write)

```bash
openclaw config set agents.entries.<id>.model.primary <provider>/<model>
```

`<provider>/<model>` is a reference such as `anthropic/claude-sonnet-5-5`. `openclaw agents add` gives the new agent the default model, so skip this step when the default model is the one the character runs on.

A Claude model that runs through Claude Code needs its runtime entry. The entry is absent on a gateway with no Anthropic API key that has not signed an Anthropic model in through Claude Code:

```bash
openclaw config set 'agents.entries.<id>.models["<provider>/<model>"].agentRuntime.id' claude-cli
```

Without it the first turn stops at `No API key found for provider "anthropic"`. A gateway with an Anthropic API key, or one that already runs Claude models through Claude Code, skips that command.

Check: `openclaw agents list` prints `Model: <provider>/<model>` on the `<id>` row.

## 3. Copy the persona

```bash
cp <id>/SOUL.md "<workspace>/SOUL.md" && rm -f "<workspace>/BOOTSTRAP.md"
```

OpenClaw puts `SOUL.md` in front of the model in every chat session, in the system prompt's Project Context, as `SOUL.md: persona/tone`. `BOOTSTRAP.md` starts the stock birth sequence: with it in the workspace, the first reply asks what to call the agent, offers a vibe line and avatars, and writes the answers into `IDENTITY.md` and `SOUL.md`, over the persona copied here.

Check: `head -1 "<workspace>/SOUL.md"` prints `# <name>`, the name from the card.

## 4. Copy the skills

The agent loads skills from `<workspace>/skills/`, one folder per skill, ahead of every other skill source.

```bash
mkdir -p "<workspace>/skills" && cp -R <id>/skills/<id>-tastes <YUI checkout>/skills/yui-speaking <YUI checkout>/skills/yui-control <YUI checkout>/skills/yui-daily-briefing <YUI checkout>/skills/yui-routine <YUI checkout>/skills/yui-own-time "<workspace>/skills/"
```

OpenClaw reads each skill's `name` and `description`; the shared skills' `license` line is ignored. The folder is read at the next turn, with the gateway running.

Add `thread-producer` when the user wants it:

```bash
cp -R <YUI checkout>/skills/thread-producer "<workspace>/skills/"
```

Check: `openclaw skills list --agent <id>` prints `yui-speaking`, `yui-control`, `<id>-tastes`, `yui-daily-briefing`, `yui-routine` and `yui-own-time`, each `✓ ready`, beside the skills the gateway already holds.

After the copy above, check the routine and briefing skills with:

```bash
sed -n 2p "<workspace>/skills/yui-routine/SKILL.md"
python3 "<workspace>/skills/yui-daily-briefing/scripts/briefing.py" --help
```

The first prints `name: yui-routine`. The second prints the briefing script's usage and exits 0. It needs Python 3 (CI runs 3.13), and `--help` needs no spool.

## 5. Connect YUI to the gateway

Follow [`yui-openclaw-setup`](../skills/yui-openclaw-setup/SKILL.md) for this gateway. It installs the `openclaw-yui` plugin, provisions the socket key, and shows where the key goes in YUI. Skip this step when YUI already talks to this gateway.

Check:

```bash
openclaw channels status
```

It prints `- YUI default: enabled, configured, running`.

## 6. Bind the YUI chat to the agent (config write)

A YUI chat is a direct peer on channel `yui` with an id of its own, so one channel-wide binding covers every chat and every account. This moves every YUI chat on this gateway to `<id>`; with no binding a chat reaches the default agent.

```bash
openclaw agents bind --agent <id> --bind 'yui:*'
```

The YUI channel reads the bindings when it starts, so a chat opened after the binding still reaches the default agent until the gateway restarts. Ask the user to restart it, as the setup skill's restart step does.

Check: after the restart, open a new chat in YUI, send one message, then

```bash
openclaw sessions list --agent <id> --active 5 --json | grep -o '"key": "agent:<id>:yui:[^"]*"'
```

It prints the new chat's session key, `agent:<id>:yui:default:direct:<chat id>`, among the sessions of the last five minutes. Nothing printed means the chat did not reach `<id>`: it went to another agent, and `openclaw sessions list --agent main --active 5 --json` shows a key `agent:main:yui:...` for the same chat; or it never reached OpenClaw, and step 5's check is the one to repeat.

## 7. Check that a turn reads a YUI skill

A turn reads a skill either as a file, at the `SKILL.md` path the system prompt lists for it, or by name through `skills_read`. OpenClaw keeps every tool call of a run, with its arguments, in the agent's default SQLite store; a gateway on another store has no such file. The script reads the agent's most recent run, so run it right after the test turn: a later turn in any session of this agent replaces the run it reads.

```bash
python3 - "<agent dir>/openclaw-agent.sqlite" <<'EOF'
import json, os, sqlite3, sys

if not os.path.exists(sys.argv[1]):
    sys.exit("no store at " + sys.argv[1])
db = sqlite3.connect(sys.argv[1])
found = db.execute(
    "select run_id from trajectory_runtime_events where run_id is not null "
    "order by created_at desc, seq desc limit 1").fetchone()
if found is None:
    print("no events in this store")
    sys.exit(0)
run = found[0]
events = []
for (text,) in db.execute(
        "select event_json from trajectory_runtime_events where run_id = ? "
        "order by created_at, seq", (run,)):
    try:
        events.append(json.loads(text))
    except ValueError:
        continue
calls = [e.get("data") or {} for e in events if e.get("type") == "tool.call"]
names = ("yui-speaking", "yui-control")
paths = tuple("skills/" + n + "/SKILL.md" for n in names)


def read_path(call):
    name, args = call.get("name"), call.get("args") or {}
    if name == "read":
        blob = json.dumps(args, ensure_ascii=False)
        return next((p for p in paths if p in blob), None)
    if name == "skills_read":
        return "skills/" + args["name"] + "/SKILL.md" if args.get("name") in names else None
    if name == "dispatch_action" and args.get("id") == "skills_read":
        inner = args.get("args") or {}
        return "skills/" + inner["name"] + "/SKILL.md" if inner.get("name") in names else None


read = sorted({p for c in calls for p in [read_path(c)] if p})
print("run", run, "read " + ", ".join(read) if read
      else "no read of a shared YUI skill; tools: " +
      (", ".join(sorted({c.get("name", "?") for c in calls})) or "none"))
EOF
```

Check: send one turn from YUI that asks what she can see or do in the app, then run the script. It prints `read skills/yui-speaking/SKILL.md` or `read skills/yui-control/SKILL.md` for the agent's most recent run. `no events in this store` means the store holds no run at all, and `no store at` that the path is wrong.

`no read of a shared YUI skill` means this run read none. A turn that needs no skill reads none: a request to show her mood ran its tools and read nothing. When a question about the app also reads none, check that step 4's list holds `yui-speaking` and `yui-control`, and that the agent's tool policy offers a file-read or skill-read tool.

## What the agent profile holds

- `SOUL.md`: the persona, in the card's language, at the workspace root.
- `skills/<id>-tastes`: the character's tastes.
- `skills/yui-speaking`, `skills/yui-control`, `skills/yui-daily-briefing`, `skills/yui-routine`, `skills/yui-own-time`: the shared YUI skills.