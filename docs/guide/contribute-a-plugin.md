---
description: "List your YUI plugin for other users, or add an official one to the repository. Also where to share characters and skills."
---

# Contribute a plugin

A plugin that works from a folder can be listed, so other users install it from the **Plugins** group on **Connection**. Two routes lead there: a community listing, or an official plugin inside the YUI repository.

To do this with a coding agent, paste this line:

```text
Contribute my YUI plugin at <path>, following https://raw.githubusercontent.com/yw0nam/YUI/main/coding-agents/yui-dev/skills/yui-plugin/SKILL.md
```

Take the community route when the plugin stays in your own GitHub repository. Take the official route when YUI should ship the plugin itself, and only after a maintainer agrees to it.

## Choose the right path

Pick whichever of these four fits your plugin:

- **Official `YUI-hosted` plugin** (`plugins/<id>/`) ships in the YUI repository only when all three hold: it runs locally on the user's desktop with a remote backend, it uses features only YUI offers (per-character isolation, pushing signals to her, returning images, in-app consent and install; [Write a plugin](./write-a-plugin.md) names each contract), and it serves a proven multi-user workflow.
- **`Backend-attached` MCP** covers external SaaS and API integrations (mail, calendar, Slack, Notion) and backend-machine tools. They attach directly to the backend agent, so YUI holds no third-party OAuth tokens.
- **Portable `Skill`** (`skills/<name>/SKILL.md`) is a backend-agnostic workflow built from existing YUI surfaces: `/threads`, `/signals`, `first_activity`, `yui_run`. See [Skills](https://github.com/yw0nam/YUI/blob/main/skills/README.md).
- **Agent-added and Community `Catalog` plugins** stay outside the YUI repository. An agent-added plugin (`yui.plugins.add`) is a personal local tool: a character's agent writes it into the app data's `plugins/agent/`, and you approve it on a card. A Community `Catalog` plugin is a third-party plugin from its author's repository, listed in `plugins/catalog.json`.

## List a community plugin

A **Community** plugin lives in the author's public GitHub repository, and YUI installs it from:

- The plugin folder's `.claude-plugin/plugin.json` on the default branch, carrying the current `version`; the folder is the repo root unless the entry names `path`.
- A GitHub release tagged `v<version>`.
- One asset per declared platform, named `<id>-<version>-<platform>.zip`, where `<platform>` is `darwin-arm64` or `windows-x64`.
- A zip rooted at the plugin folder, holding `.claude-plugin/plugin.json` with the entry's `id` and the tagged version.
- `checksums.txt` in that release, one `sha256sum` line per asset: `<hex>  <file>` or `<hex> *<file>`.

### Publish the release

Put the plugin in a public GitHub repository, then publish a release that meets every line above. YUI reads the version from the default branch, so a release goes out before its version reaches that branch.

### Add it to the catalog

1. Open a PR that adds the plugin to `community` in `plugins/catalog.json`: `repo` as `<owner>/<name>`, `path` as the repo-relative folder holding the plugin (omitted when the plugin is the repo root), and `platforms` naming the platforms the release has an asset for. Keep `community` sorted by `id`.

   ```json
   "community": [
     {
       "id": "my-plugin",
       "repo": "owner/yui-my-plugin",
       "platforms": ["darwin-arm64", "windows-x64"]
     }
   ]
   ```

   A plugin kept in a subfolder adds `"path": "plugin"` to its entry.

2. On the first listing, a maintainer reads the plugin's source and installs it once before merging.

### Ship an update

An update needs no PR. Publish a release with another version, and put that version on the default branch. YUI clears the user's approval on a community update, so the user allows the updated version again ([Plugins § Update](./plugins.md#update)).

## Add an official plugin

An **Official** plugin lives under `plugins/<id>/` in the YUI repository, and the release workflow builds and releases it. [Build, Run & Logs § Plugin releases](https://github.com/yw0nam/YUI/blob/main/docs/agent-guide/build-run.md#plugin-releases) carries the tag, the version rule and the zip layout.

Open the issue first, from the [feature task template](https://github.com/yw0nam/YUI/blob/main/.github/ISSUE_TEMPLATE/feature_task.md), so a maintainer can agree that YUI ships this plugin.

After that agreement, the rest sits in two places:

- [Plugins & CI](https://github.com/yw0nam/YUI/blob/main/docs/agent-guide/plugins.md) holds the folder layout and the local checks.
- Build, Run & Logs § Plugin releases above holds the tag and the release.

To build the plugin itself first, see [Write a plugin](./write-a-plugin.md).

## Community sharing hub

GitHub Discussions holds the sharing hub for plugins, skills, and character files. It is a place to publish and discuss, not a storefront.

- **Plugins.** A Community entry is listed in the Catalog only through a curated pull request review of `plugins/catalog.json`, a `sha256` check of the release's `checksums.txt`, and a fresh consent on update. There is no unmoderated open-upload marketplace. Share a plugin in [Plugins](https://github.com/yw0nam/YUI/discussions/categories/plugins).
- **Skills.** Share portable `SKILL.md` workflows in [Skills](https://github.com/yw0nam/YUI/discussions/categories/skills). Treat every shared `SKILL.md` as executable code, and read its shell and external commands before you install it into a backend agent.
- **Characters.** Share a character file (`.yui`) in the [Profiles](https://github.com/yw0nam/YUI/discussions/categories/profiles) category. Bundle only assets you have the right to redistribute. For a VRM or voice you cannot share, such as a BOOTH or VRoid Hub model, post a recipe that links the original creator's page.

YUI has no in-app list of shared characters.
