---
description: "Install YUI on a Mac with Apple Silicon or a Windows x64 PC from a release build, with a coding agent, or from source."
---

# Install

Install YUI from a release build, with a coding agent, or from source.

![The character window on a transparent desktop](/shots/pet.png)

1. **From a release build.** Each release on the [Releases page](https://github.com/yw0nam/YUI/releases) carries a build: `.dmg` for macOS on Apple Silicon, and `.msi` or `-setup.exe` for Windows x64. The macOS build is signed ad hoc, so allow the first launch once under System Settings → Privacy & Security → Open Anyway.

2. **With a coding agent.** Paste this into Claude Code, Codex, OpenCode, or Cursor. The agent follows [Install with a coding agent](install.md).

   ```text
   Install https://github.com/yw0nam/YUI following https://raw.githubusercontent.com/yw0nam/YUI/main/docs/guide/install.md
   ```

3. **From source.** Building needs Node.js with [pnpm](https://pnpm.io/) and Rust with the [Tauri v2 toolchain](https://v2.tauri.app/start/prerequisites/). Then run:

   ```bash
   pnpm install
   pnpm tauri dev        # transparent desktop-pet window on port 1420 (recommended)
   pnpm tauri:dev        # same window on an auto-picked free port, so worktrees run side by side
   pnpm dev              # browser-only, no Tauri shell
   pnpm build            # production build
   ```

## First launch

With no chat connected, she says so, and **Connect** opens the **Connection** tab. There you connect the agent you already run, or set a Chat Completions server by hand.

## Load your own VRM model

One VRM model ships with the app: `AvatarSample_A.vrm`. To use another VRM 1.0 or 0.x model, open **Character**, and use **Add from file…** under **Look**.

**Find models on VRoid Hub** sits below it. It opens VRoid's official sample models in your browser. Download a `.vrm` file there and add it the same way.

## Next

- [How YUI works](how-it-works.md): the body, the brain and one turn.
- [Connect a backend](connect-a-backend.md): one OpenAI key, a local model, or an agent.
- [Voice in and out](voice.md): TTS and STT.
