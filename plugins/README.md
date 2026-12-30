# Plugins

A plugin gives YUI's characters something new to do: a tool her brain can call, or a way for the outside world to reach her. The official ones live in this folder. Plugins for Claude Code and Codex are in [Coding agents](../coding-agents/README.md).

| Plugin | What it does | How you get it |
| --- | --- | --- |
| [browser](browser/README.md) | She searches the web and opens pages in ego lite, then tells you what she found. | In YUI: **Settings › Connection › Plugins**, then **Add a plugin** |
| [herdr](herdr/README.md) | She watches your coding agents in herdr panes and answers their questions, here and on saved SSH machines. | In YUI: **Settings › Connection › Plugins**, then **Add a plugin** |

## She looks things up in your browser

<a href="https://youtu.be/XB-jRXspJ_E"><img src="../docs/public/yui-scenario-browse.gif" alt="The user asks Yangyang in the chat window to search for yw0nam/YUI; ego lite opens the Google results beside her, and she answers that she found the GitHub project" width="560"></a>

Install the official `browser` plugin from [YUI's plugin list](../docs/guide/plugins.md) and turn it on. Then she searches the web, opens pages in ego lite, and tells you what she found. ego lite is the only supported browser, and it must be installed and run once first.

While the plugin is on, a script runs with your permissions and can read your files, run programs, and reach every site signed in on ego lite's YUI profile.

## She watches your coding agents

Install [herdr](https://herdr.dev) and start it once. Install the official `herdr` plugin from [YUI's plugin list](../docs/guide/plugins.md) and turn it on. Then she hears when an agent finishes or waits on a question, here and on every enabled herdr machine, and can read and answer it.

While the plugin is on, the backend can type into your coding-agent sessions on every watched machine with your permissions: submit prompts and send key presses.

## Make your own

- [Plugins](../docs/guide/plugins.md): install, turn on, and allow a plugin.
- [Write a plugin](../docs/guide/write-a-plugin.md): give a character new MCP tools or skills.
- [Contribute a plugin](../docs/guide/contribute-a-plugin.md): list yours in the Catalog or ship it in this repository.
