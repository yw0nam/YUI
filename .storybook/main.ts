import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/react-vite";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.tsx"],
  framework: "@storybook/react-vite",
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    // vite.config.ts sets root to src/windows for Tauri's multi-window HTML entries.
    // Pin root explicitly to the repo root and relax strictPort while keeping __APP_VERSION__
    // and serveDir middleware plugins from vite.config.ts intact.
    root: REPO_ROOT,
    server: {
      ...viteConfig.server,
      strictPort: false,
    },
  }),
};

export default config;
