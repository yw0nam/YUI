/** Wires the Threads window: the store's snapshots into the view, the view's read marks to the store, main's attached Threads into the pane and its Attach to chat back, the Terminal tab, the Thread turns menu, its frame, open and close, theme and language. */

import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AttachedThread } from "../../../../contract";
import { createStateMirror } from "../../../../io/bridge/core/state-mirror";
import { createSettingsBridge } from "../../../../io/bridge/settings-bridge";
import { createThreadsClient } from "../../../../io/threads/threads-client";
import { createLogger } from "../../../../logger";
import {
  createTextSizeSettings,
  localStorageTextSizeStorage,
} from "../../../../settings/appearance/text-size-settings";
import {
  createThemeSettings,
  localStorageThemeStorage,
} from "../../../../settings/appearance/theme-settings";
import {
  createAgentNotifySettings,
  localStorageAgentNotifyStorage,
} from "../../../../settings/backend/agent-notify-settings";
import {
  createThreadTurnsSettings,
  localStorageThreadTurnsStorage,
} from "../../../../settings/threads/thread-turns-settings";
import {
  createThreadsWindowSettings,
  localStorageThreadsWindowStorage,
} from "../../../../settings/threads/threads-window-settings";
import { isTauri } from "../../../../tauri-env";
import { reloadFromStorage as reloadLocale } from "../../../../ui/i18n";
import { applyTextScale } from "../../../../ui/theme/apply-text-scale";
import { applyTheme } from "../../../../ui/theme/apply-theme";
import { createThreadsView } from "../../ui/window/threads-view";
import { createThreadsPlacement } from "./threads-placement";
import { createThreadsPresence } from "./threads-presence";
import { createThreadsResize } from "./threads-resize";
import { wireTerminalTab } from "./wire-terminal-tab";
import { wireTurnsMenu } from "./wire-turns-menu";

const log = createLogger("wire-threads-window");

export async function wireThreadsWindow(deps: {
  app: HTMLElement;
  lifecycle: { register(teardown: () => void): void; dispose(): void };
}): Promise<void> {
  const { register } = deps.lifecycle;
  const themeSettings = createThemeSettings({ storage: localStorageThemeStorage() });
  const textSizeSettings = createTextSizeSettings({ storage: localStorageTextSizeStorage() });
  const threadTurnsSettings = createThreadTurnsSettings({
    storage: localStorageThreadTurnsStorage(),
  });
  const agentNotifySettings = createAgentNotifySettings({
    storage: localStorageAgentNotifyStorage(),
  });
  const bridge = createSettingsBridge(undefined, { windowKind: "threads" });
  const turnsMenu = wireTurnsMenu({
    turns: threadTurnsSettings,
    agentNotify: agentNotifySettings,
    emitSettingsChanged: bridge.emitSettingsChanged,
  });
  const client = createThreadsClient();
  // Main sends its attached Threads on every change and answers this window's ready.
  const attached = createStateMirror<AttachedThread[]>({
    initial: [],
    on: (cb) => bridge.onThreadsAttached(({ threads }) => cb(threads)),
    ask: () => {},
  });
  const settings = createThreadsWindowSettings({ storage: localStorageThreadsWindowStorage() });
  const placement = createThreadsPlacement({ settings });
  const resize = createThreadsResize({
    current: placement.current,
    apply: placement.apply,
    save: placement.save,
    nextFrame: (cb) => requestAnimationFrame(cb),
  });
  const view = createThreadsView({
    mount: deps.app,
    now: Date.now,
    onRead: (id) =>
      void client
        .read(id)
        .catch((error) => log.warn("thread_read_failed", { error: String(error) })),
    onClose: () => presence.close(),
    listCollapsed: settings.get().listCollapsed,
    onListCollapsed: settings.setListCollapsed,
    listWidth: settings.get().listWidth ?? null,
    onListWidth: settings.setListWidth,
    resize,
    terminal: wireTerminalTab({ register, settings }),
    onTurnsLevel: turnsMenu.pick,
    attached,
    onAttach: (thread) => bridge.emitThreadsAttachRequest({ op: "toggle", thread }),
  });
  const presence = createThreadsPresence({
    view,
    show: placement.open,
    focus: placement.focus,
    raise: placement.raise,
    hide: placement.hide,
    emitClosed: bridge.emitThreadsClosed,
    emitPresented: (present) => bridge.emitThreadsPresented({ present }),
  });

  // Drains LIFO, so registered in reverse of the teardown order.
  register(() => themeSettings.dispose());
  register(() => textSizeSettings.dispose());
  register(() => threadTurnsSettings.dispose());
  register(() => agentNotifySettings.dispose());
  register(() => bridge.dispose());
  register(() => attached.dispose());
  register(() => client.dispose());
  register(() => view.dispose());
  register(turnsMenu.draw(view.setTurns));
  register(() => placement.dispose());
  register(
    applyTheme({
      store: themeSettings,
      root: document.documentElement,
      setNativeTheme: isTauri() ? (theme) => getCurrentWindow().setTheme(theme) : undefined,
    }),
  );
  register(applyTextScale({ store: textSizeSettings, root: document.documentElement }));
  register(client.subscribe(view.update));
  register(view.onHeadPointerDown(placement.startDrag));
  register(
    bridge.onThreadsOpen(({ chip, pet, tab, thread, focus, present }) =>
      presence.open(chip, tab, { pet, thread, focus, present }),
    ),
  );
  register(
    bridge.onSettingsChanged(() => {
      reloadLocale();
      themeSettings.reloadFromStorage();
      textSizeSettings.reloadFromStorage();
      threadTurnsSettings.reloadFromStorage();
      agentNotifySettings.reloadFromStorage();
    }),
  );
  window.addEventListener("beforeunload", deps.lifecycle.dispose);

  // A reload while the window showed would leave it shown with nothing open in it.
  if (isTauri()) {
    await placement
      .hide()
      .catch((error) => log.warn("threads_boot_hide_failed", { error: String(error) }));
  }
  // Main answers the ready with its attached Threads, which the mirror must be listening for.
  await bridge.listening();
  const navigation = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  // Main hears the reload as a close, so the next chip press opens a fresh window.
  if (navigation?.type === "reload") bridge.emitThreadsClosed();
  bridge.emitThreadsReady();
}
