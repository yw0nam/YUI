/** Main's Threads clients, its window controller, and the open requests they serve, opened together. */

import type { SettingsBridge } from "../../../../io/bridge/settings-bridge";
import type { TerminalClient } from "../../../../io/terminal/terminal-client";
import { createTerminalClient } from "../../../../io/terminal/terminal-client";
import { onTerminalOpen } from "../../../../io/terminal/terminal-open-event";
import type { ThreadsClient } from "../../../../io/threads/threads-client";
import { createThreadsClient } from "../../../../io/threads/threads-client";
import {
  createThreadsWindowController,
  type ThreadsWindowController,
} from "../../../../io/window/openers/threads-window";
import { wireThreadsOpenRequests } from "./wire-threads-open-requests";

export function createMainThreads(deps: {
  bound: boolean;
  bridge: Parameters<typeof createThreadsWindowController>[0]["bridge"] &
    Pick<SettingsBridge, "onThreadsOpenRequest">;
  register: (teardown: () => void) => void;
}): {
  threads: ThreadsClient | null;
  terminal: TerminalClient | null;
  threadsWindow: ThreadsWindowController | null;
} {
  if (deps.bound) return { threads: null, terminal: null, threadsWindow: null };
  // Threads belong to the main character: one client feeds the chip, the two tools and the waiting line.
  const threads = createThreadsClient();
  deps.register(() => threads.dispose());
  // Access requests wait on the main chip beside the Threads.
  const terminal = createTerminalClient();
  deps.register(() => terminal.dispose());
  // The chip, the tray's Terminal item and every bound window's Character menu open one Threads window.
  const threadsWindow = createThreadsWindowController({ bridge: deps.bridge });
  deps.register(() => threadsWindow.dispose());
  deps.register(
    wireThreadsOpenRequests({
      onTerminalOpen,
      onThreadsOpenRequest: deps.bridge.onThreadsOpenRequest,
      threadsWindow,
    }),
  );
  return { threads, terminal, threadsWindow };
}
