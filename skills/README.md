# Skills

A skill teaches the agent behind a character a new job. Each skill is written as a `SKILL.md` that the agent reads when the job comes up.

Skills belong to the brain, not to the app. Install one in the agent you connected, such as [Hermes Agent](../integrations/hermes/README.md), for example by copying its folder into the agent's skills folder.

| Skill | What it teaches |
| --- | --- |
| [yui-daily-briefing](yui-daily-briefing/SKILL.md) | Speak a daily briefing on the first activity of the day or on request, and build the scheduled producers that write it. |
| [thread-producer](thread-producer/SKILL.md) | Post outside conversations — pull requests, mail, chat threads — to YUI's Threads, and act on them when the user asks. |
| [yui-control](yui-control/SKILL.md) | Use YUI through the `yui_run` tool: settings, state, info, look, Threads, terminals, plugins and the guides. |

Skills for a coding agent that extends YUI, such as building a plugin, ship in the `yui-dev` plugin ([Coding agents](../coding-agents/README.md)). For the plugin guide, see [Write a plugin](../docs/guide/write-a-plugin.md).

## Choosing what to share

Write a portable `Skill` when the workflow runs on any backend and combines YUI's existing surfaces (`/threads`, `/signals`, `first_activity`, `yui_run`). Write a plugin when the work needs tools YUI hosts itself, and use `Backend-attached` MCP for an external service's own tools. [`Choose the right path`](../docs/guide/contribute-a-plugin.md#choose-the-right-path) holds the four-tier selection bar: Official `YUI-hosted` Plugin, `Backend-attached` MCP, Portable `Skill`, and Agent-added & Community `Catalog`.

Share and discuss skills, plugins, and profiles in GitHub Discussions: [Skills](https://github.com/yw0nam/YUI/discussions/categories/skills), [Plugins](https://github.com/yw0nam/YUI/discussions/categories/plugins), and [Profiles](https://github.com/yw0nam/YUI/discussions/categories/profiles).

A shared `SKILL.md` is executable code. Read its shell and external commands before you install it into a backend agent.
