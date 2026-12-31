# Skills

A skill teaches the agent behind a character a new job. Each skill is written as a `SKILL.md` that the agent reads when the job comes up.

Skills belong to the brain, not to the app. Install one in the agent you connected, such as [Hermes Agent](../integrations/hermes/README.md), for example by copying its folder into the agent's skills folder.

| Skill | What it teaches |
| --- | --- |
| [yui-speaking](yui-speaking/SKILL.md) | Answer as a character: read the `<observation>` block, choose whether to speak, only show a face or motion, look first or stay quiet, and use the Mood, relation and addressing tools. |
| [yui-profile-build](yui-profile-build/SKILL.md) | Build an agent profile from a character card: `SOUL.md` and a tastes skill, placed on the backend agent. |
| [yui-daily-briefing](yui-daily-briefing/SKILL.md) | Speak a daily briefing on the first activity of the day or on request, and build the scheduled producers that write it. Sets up a morning briefing from one sentence, with a trial and a keep-or-drop decision. |
| [thread-producer](thread-producer/SKILL.md) | Post outside conversations — pull requests, mail, chat threads — to YUI's Threads, and act on them when the user asks. |
| [yui-control](yui-control/SKILL.md) | Use YUI through the `yui_run` tool: settings, state, info, look, Threads, the activity record while it is on, terminals, plugins, guides, and the file and command consent rules. |
| [yui-routine](yui-routine/SKILL.md) | Run a co-working Focus and standing check-ins, set a reminder before each meeting, keep daily goals and dated reflections in the agent's own memory, and carry them between the desk and the user's phone. |
| [yui-own-time](yui-own-time/SKILL.md) | Take regular time for the character's own interests: keep up to three wants in the agent's memory, follow one a little at a time, and write the user a letter about each. |

Skills for a coding agent that extends YUI, such as building a plugin, ship in the `yui-dev` plugin ([Coding agents](../coding-agents/README.md)). For the plugin guide, see [Write a plugin](../docs/guide/write-a-plugin.md).

## Choosing what to share

Write a portable `Skill` when the workflow runs on any backend and combines YUI's existing surfaces (`/threads`, `/signals`, `first_activity`, `yui_run`). [Choose the right path](../docs/guide/contribute-a-plugin.md#choose-the-right-path) tells you when a plugin or an MCP server fits instead.

Share a skill in [Skills](https://github.com/yw0nam/YUI/discussions/categories/skills); [Contribute a plugin § Community sharing hub](../docs/guide/contribute-a-plugin.md#community-sharing-hub) links the category for plugins and characters too.

A shared `SKILL.md` is executable code. Read its shell and external commands before you install it into a backend agent.
