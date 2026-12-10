# Place an agent profile on OpenClaw

This page places an agent profile built by [`skills/yui-profile-build`](../../../skills/yui-profile-build/SKILL.md) on OpenClaw. `<id>` is the agent profile's name, which the builder wrote down. `<workspace>` and `<agent dir>` are the two paths `openclaw agents list` prints on the agent's row: the persona and the skills live in `<workspace>`, the agent's session store in `<agent dir>`. `<model>` is the model the character runs on. `<YUI checkout>` is the folder of this repository on the computer you run the commands on. Run the commands from the folder that holds the built `<id>` folder.

Steps 1, 2 and 6 write OpenClaw's config. An agent with a shell on the gateway's computer runs the `openclaw` command each step gives. An agent running inside OpenClaw calls its `openclaw` tool with the same change and waits for the user to approve it ("Allow once").

Every command here was run on OpenClaw 2026.11.12.

## 1. Create the OpenClaw agent (config write)

```bash
openclaw agents add <id> --workspace ~/.openclaw/workspace-<id> --non-interactive
```

The command creates the agent, its workspace and its state folder. The workspace starts with the stock `AGENTS.md`, `SOUL.md`, `IDENTITY.md`, `USER.md` and `BOOTSTRAP.md`. `--workspace` takes any folder on the gateway's computer and creates it, with its parents; `~/.openclaw/workspace-<id>` matches the default state folder, and a gateway with another one takes a workspace beside it.

`--bind`, `--role` and `--agent-dir` need the gateway stopped, so this page binds in step 6. A character that goes on an agent that already exists skips this step and takes `<workspace>` and `<agent dir>` from that agent's row.

Check: `openclaw agents list` prints a row for `<id>` with a Workspace and an Agent dir. A list that holds `main` alone means the agent is not there.

## 2. Set the agent's model (config write)

```bash
openclaw config set agents.entries.<id>.model.primary <model>
```

A model that runs through Claude Code also needs its runtime:

```bash
openclaw config set 'agents.entries.<id>.models["<model>"].agentRuntime.id' claude-cli
```

Without that entry a Claude model stops at `No API key found for provider "anthropic"`; with it, the model runs on the existing Claude Code login.

Check: `openclaw agents list` prints `Model: <model>` on the `<id>` row.

## 3. Copy the persona

```bash
cp <id>/SOUL.md "<workspace>/SOUL.md" && rm -f "<workspace>/BOOTSTRAP.md"
```

OpenClaw puts `SOUL.md` in front of the model in every session, in the system prompt's Project Context, as `SOUL.md: persona/tone`. `BOOTSTRAP.md` starts the stock birth sequence: with it in the workspace, the first reply asks what to call the agent, offers a vibe line and avatars, and writes the answers into `IDENTITY.md` and `SOUL.md`, over the persona copied here.

Check: `head -1 "<workspace>/SOUL.md"` prints `# <name>`, the name from the card.

## 4. Copy the skills

The agent loads skills from `<workspace>/skills/`, one folder per skill, ahead of every other skill source.

```bash
mkdir -p "<workspace>/skills" && cp -R <id>/skills/<id>-tastes <YUI checkout>/skills/yui <YUI checkout>/skills/yui-speaking <YUI checkout>/skills/yui-control "<workspace>/skills/"
```

OpenClaw reads each skill's `name` and `description`; the shared skills' `license` line is ignored. The folder is read at the next turn, with the gateway running.

Add the other shared skills when the user wants them:

```bash
cp -R <YUI checkout>/skills/yui-daily-briefing <YUI checkout>/skills/yui-routine <YUI checkout>/skills/thread-producer "<workspace>/skills/"
```

Check: `openclaw skills list --agent <id>` prints `yui`, `yui-speaking`, `yui-control` and `<id>-tastes`, each `✓ ready`, beside the skills the gateway already holds.

## 5. Connect YUI to the gateway

Follow [`yui-openclaw-setup`](../skills/yui-openclaw-setup/SKILL.md) for this gateway. It installs the `openclaw-yui` plugin, provisions the socket key, and shows where the key goes in YUI. Skip this step when YUI already talks to this gateway.

Check:

```bash
openclaw channels status
```

It prints `- YUI default: enabled, configured, running`.

## 6. Bind the YUI chat to the agent (config write)

A YUI chat is a direct peer on channel `yui` with an id of its own, so one channel-wide binding covers every chat and every account. With no binding the chat reaches the default agent.

```bash
openclaw agents bind --agent <id> --bind 'yui:*'
```

The binding applies without a gateway restart, to chats created after it.

Check: open a new chat in YUI, send one message, then

```bash
openclaw sessions list --agent <id> --active 5 --json | grep -o '"key": "agent:<id>:yui:[^"]*"'
```

It prints the new chat's session key, `agent:<id>:yui:default:direct:<chat id>`, among the sessions of the last five minutes. Nothing printed means the chat went to another agent: `openclaw sessions list --agent main --active 5 --json` then shows a key `agent:main:yui:...` for the same chat.

## 7. Check that a turn reads a YUI skill

A turn reads a skill with a file-read tool, at the `SKILL.md` path the system prompt lists for it; OpenClaw keeps every tool call of a turn, with its arguments, in the agent's session store.

```bash
python3 - "<agent dir>/openclaw-agent.sqlite" <<'EOF'
import json, sqlite3, sys

db = sqlite3.connect(sys.argv[1])
rows = [json.loads(j) for (j,) in db.execute(
    "select event_json from trajectory_runtime_events "
    "where event_json != '' order by rowid desc limit 400")]
run = rows[0]["runId"] if rows else None
calls = [r["data"] for r in rows if r.get("runId") == run and r.get("type") == "tool.call"]
paths = ("skills/yui/SKILL.md", "skills/yui-speaking/SKILL.md", "skills/yui-control/SKILL.md")
read = sorted({p for p in paths for c in calls
               if c.get("name") in ("read", "skills_read")
               and p in json.dumps(c.get("args"), ensure_ascii=False)})
tools = sorted({c.get("name", "?") for c in calls})
print("run", run, "read " + ", ".join(read) if read
      else "no read of a shared YUI skill; tools: " + (", ".join(tools) if tools else "none"))
EOF
```

Check: send one turn from YUI about the app or her body, then run the script. It prints `read skills/yui/SKILL.md`, `read skills/yui-speaking/SKILL.md` or `read skills/yui-control/SKILL.md` for the chat's last turn; a turn can read `yui-speaking` or `yui-control` without stopping at `yui`. A turn about something else can read no skill and prints `no read of a shared YUI skill; tools: none`.

`no read of a shared YUI skill` with tools named after it means the skills did not load: check that step 4's list holds `yui`, and that the agent's tool policy offers a file-read tool.

## What the agent profile holds

- `SOUL.md`: the persona, in the card's language, at the workspace root.
- `skills/<id>-tastes`: the character's tastes.
- `skills/yui`, `skills/yui-speaking`, `skills/yui-control`: the shared YUI skills.