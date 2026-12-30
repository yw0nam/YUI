/** Main's Threads clients, its window controller, the open requests they serve, and the attach bridge, opened together. */

import type { SettingsBridge } from "../../../../io/bridge/settings-bridge";
import { createTerminalClient, type TerminalClient } from "../../../../io/terminal/terminal-client";
import { onTerminalOpen } from "../../../../io/terminal/terminal-open-event";
import { createThreadsClient, type ThreadsClient } from "../../../../io/threads/threads-client";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import {
  createThreadsWindowController,
  type ThreadsWindowController,
} from "../../../../io/window/openers/threads-window";
import { wireThreadsOpenRequests } from "./wire-threads-open-requests";

type ThreadsAttachBridge = Pick<
  SettingsBridge,
  "onThreadsAttachRequest" | "emitThreadsAttached" | "onThreadsReady" | "onUserTurnRouted"
>;

export function createMainThreads(deps: {
  bound: boolean;
  bridge: Parameters<typeof createThreadsWindowController>[0]["bridge"] &
    Pick<SettingsBridge, "onThreadsOpenRequest"> &
    ThreadsAttachBridge;
  register: (teardown: () => void) => void;
  footprint?: ReadFootprint;
}): {
  threads: ThreadsClient | null;
  terminal: TerminalClient | null;
  threadsWindow: ThreadsWindowController | null;
  /** The bridge Threads are attached over; main's window only, since only main can read Threads. */
  threadsAttach: ThreadsAttachBridge | undefined;
} {
  if (deps.bound)
    return { threads: null, terminal: null, threadsWindow: null, threadsAttach: undefined };
  // Threads belong to the main character: one client feeds the chip, the two tools and the waiting line.
  const threads = createThreadsClient();
  deps.register(() => threads.dispose());
  // Access requests wait on the main chip beside the Threads.
  const terminal = createTerminalClient();
  deps.register(() => terminal.dispose());
  // The chip, the tray's Terminal item and every bound window's Character menu open one Threads window.
  const threadsWindow = createThreadsWindowController({
    bridge: deps.bridge,
    footprint: deps.footprint,
  });
  deps.register(() => threadsWindow.dispose());
  deps.register(
    wireThreadsOpenRequests({
      onTerminalOpen,
      onThreadsOpenRequest: deps.bridge.onThreadsOpenRequest,
      threadsWindow,
    }),
  );
  return { threads, terminal, threadsWindow, threadsAttach: deps.bridge };
}
