# Place an agent profile on Hermes

This page places an agent profile built by [`skills/yui-profile-build`](../../../skills/yui-profile-build/SKILL.md) on Hermes Agent. `<id>` is the agent profile's name, which the builder wrote down. `<profile dir>` is the folder of the file `hermes -p <id> config path` prints. `<YUI checkout>` is the folder of this repository on the computer you run the commands on. Run the commands from the folder that holds the built `<id>` folder.

Every command here was run on Hermes Agent v1.0.0.

## 1. Create the Hermes profile

```bash
hermes profile create <id> --description "<one sentence on the character>"
```

The command also installs Hermes's bundled skills and a command wrapper in `~/.local/bin`; `--no-skills --no-alias` skips both. Hermes allows lowercase letters, digits, `_` and `-`, starting with a letter or digit, and reserves some names; when it refuses the name, pick another and use it throughout.

Check: `hermes profile list` lists `<id>`, and `hermes -p <id> config path` prints a path ending in `config.yaml`. That file's folder is `<profile dir>`.

## 2. Copy the persona

```bash
cp <id>/SOUL.md "<profile dir>/SOUL.md"
```

Check: `head -1 "<profile dir>/SOUL.md"` prints `# <name>`, the name from the card.

## 3. Copy the skills

The agent profile reads skills from `<profile dir>/skills/`.

```bash
mkdir -p "<profile dir>/skills"
cp -r <id>/skills/<id>-tastes <YUI checkout>/skills/yui <YUI checkout>/skills/yui-speaking <YUI checkout>/skills/yui-control "<profile dir>/skills/"
```

Add the other shared skills when the user wants them:

```bash
cp -r <YUI checkout>/skills/yui-daily-briefing <YUI checkout>/skills/yui-routine <YUI checkout>/skills/thread-producer "<profile dir>/skills/"
```

Check: `ls "<profile dir>/skills"` prints `yui`, `yui-speaking`, `yui-control` and `<id>-tastes`, beside any skills the Hermes profile already holds.

## 4. Install the yui platform

Follow [`yui-platform-install`](../platform/yui/skills/yui-platform-install/SKILL.md) for this Hermes profile. Its step 2 sets `platform_toolsets.yui`; the list must include `skills`. Without that toolset the platform has no `skill_view`, and no skill is read.

Check:

```bash
hermes -p <id> config get platform_toolsets.yui
```

It prints the list, and the list holds `skills`.

## 5. Check that a turn reads a YUI skill

Test turns run from a working directory outside any code workspace: from inside one, Hermes adds its coding-agent block, which YUI turns never get.

Send one user turn from YUI, then read the agent profile's `state.db`:

```bash
python3 - "<profile dir>/state.db" <<'EOF'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
rows = db.execute(
    "select tool_name, substr(content, 1, 200) from messages "
    "where tool_name = 'skill_view' and content like '%\"name\": \"yui%' "
    "order by id desc limit 5"
).fetchall()
print(rows or "no skill_view")
EOF
```

Check: a row names `yui`, `yui-speaking` or `yui-control`. The model reads the skill whose description fits the turn, which is often `yui-speaking` with no stop at `yui`. Run this on a Hermes profile that has had no turn since step 1, so a row can only come from the test turn. `no skill_view` means the turn read none of them: check the step 4 list holds `skills`, and `<profile dir>/skills/yui/SKILL.md` exists.

The first reply on a new Hermes profile also introduces her, mentions `/help` and may offer to build a profile of the user: Hermes adds that request to the first message it ever receives. Judge her voice from the second turn on.

## What the agent profile holds

- `SOUL.md`: the persona, in the card's language.
- `skills/<id>-tastes`: the character's tastes.
- `skills/yui`, `skills/yui-speaking`, `skills/yui-control`: the shared YUI skills.