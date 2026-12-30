# Place an agent profile on Hermes

This page places an agent profile built by [`skills/yui-profile-build`](../../../skills/yui-profile-build/SKILL.md) on Hermes Agent. `<id>` is the agent profile's name, which the builder wrote down. `<profile dir>` is the folder of the file `hermes -p <id> config path` prints. `<YUI checkout>` is the folder of this repository on the computer you run the commands on. Run the commands from the folder that holds the built `<id>` folder.

The commands here were run on Hermes Agent v1.0.0, and the plugin's skills were read on v1.1.2.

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

## 3. Copy the tastes skill and name the shared ones

The character's tastes skill goes into the profile. The shared YUI skills (`yui-speaking`, `yui-control`, `yui-daily-briefing`, `yui-routine`, `yui-own-time`, `thread-producer`) come with the yui platform plugin in step 4, so they are not copied.

```bash
mkdir -p "<profile dir>/skills"
cp -r <id>/skills/<id>-tastes "<profile dir>/skills/"
```

Check: `hermes skills list -p <id>` lists `<id>-tastes` as `enabled`.

Hermes names a plugin's skill `<plugin>:<skill>`. In the last section of `<profile dir>/SOUL.md`, write the shared skills as `yui:yui-speaking` and `yui:yui-control`; `<id>-tastes` keeps its name.

Check: `grep -oE 'yui:yui-(speaking|control)' "<profile dir>/SOUL.md" | sort -u` prints both names.

## 4. Install the yui platform

Follow [`yui-platform-install`](../platform/yui/skills/yui-platform-install/SKILL.md) for this Hermes profile. Its step 2 sets `platform_toolsets.yui`; the list must include `skills`. Without that toolset the platform has no `skill_view`, and no skill is read.

Check:

```bash
hermes -p <id> config get platform_toolsets.yui
ls "<profile dir>/plugins/yui/skills"
python3 "<profile dir>/plugins/yui/skills/yui-daily-briefing/scripts/briefing.py" --help
```

The first prints the list, and the list holds `skills`. The second lists the six shared skills. The third prints the briefing script's usage and exits 0. It needs Python 3 (CI runs 3.13), and `--help` needs no spool.

## 5. Check that a turn reads a YUI skill

Test turns run from a working directory outside any code workspace: from inside one, Hermes adds its coding-agent block, which YUI turns never get.

With the gateway running and a YUI character pointed at it (the install skill's last steps), send one user turn from YUI that asks what she can see or do in the app, then read the agent profile's `state.db`:

```bash
python3 - "<profile dir>/state.db" <<'EOF'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
shared = ("yui:yui-speaking", "yui:yui-control")
rows = [r for r in db.execute(
    "select tool_name, substr(content, 1, 200) from messages "
    "where tool_name = 'skill_view' order by id desc limit 20")
    if any(f'"name": "{n}"' in r[1] for n in shared)]
print(rows or "no skill_view of a shared YUI skill")
EOF
```

Check: a row names `yui:yui-speaking` or `yui:yui-control`. The model reads the skill whose description fits the turn. Run this on a Hermes profile that has had no turn since step 1, so a row can only come from the test turn.

`no skill_view of a shared YUI skill` means no recent turn read one. A turn that needs no skill reads none. When a question about the app also reads none, check the step 4 list holds `skills`, and `<profile dir>/plugins/yui/skills/yui-speaking/SKILL.md` exists.

A Hermes profile with no stored session adds a first-contact note to its first message: after the task, that reply introduces her, mentions `/help` and may offer to write down a short description of the user. Judge her voice from the second turn on.

## What the agent profile holds

- `SOUL.md`: the persona, in the card's language.
- `skills/<id>-tastes`: the character's tastes.
- `plugins/yui`: the yui platform plugin, with the shared YUI skills.