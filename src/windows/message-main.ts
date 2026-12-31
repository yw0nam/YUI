/**
 * Message window (pop-out) bootstrap — message.html entry point.
 *
 * Mounts the pet window's own speech bubble and text input standalone, under a
 * name-plate handle, in a transparent frameless window the user drags anywhere.
 * No renderer and no judgment live here: the pet window sends what to draw over
 * the message bridge, and what the user typed travels back the same way.
 */

import {
  createBubbleDisplaySettings,
  localStorageBubbleDisplayStorage,
} from "../settings/appearance/bubble-display-settings";
import {
  createTextSizeSettings,
  localStorageTextSizeStorage,
} from "../settings/appearance/text-size-settings";
import {
  createThemeSettings,
  localStorageThemeStorage,
} from "../settings/appearance/theme-settings";
import { applyTextScale } from "../ui/theme/apply-text-scale";
import { applyTheme } from "../ui/theme/apply-theme";
import "../styles.css";
import "../ui/message/message-window.css";
import { createDisposers } from "../app/disposers";
import { createMirroredName } from "../app/message/mirrored-name";
import { wireMessageSurfaceOps } from "../app/message/wire-message-surface-ops";
import { wirePlateName } from "../app/message/wire-plate-name";
import { bootCompanion } from "../app/pet-windows/companion-window";
import { wirePresetSwitch } from "../app/settings/wire-preset";
import { THINGS_LEADING_BUTTON, wireMessageThings } from "../features/things-to-do/message-window";
import { createMirroredDelegations } from "../io/bridge/delegations/delegations-bridge";
import { createMessageBridge } from "../io/bridge/message/message-bridge";
import { createMirroredReasoning } from "../io/bridge/reasoning/reasoning-bridge";
import { createSettingsBridge } from "../io/bridge/settings-bridge";
import { createMirroredWebSocketClient } from "../io/bridge/websocket/websocket-client-bridge";
import { readTranscriptAfterBoundary } from "../io/chat/conversation/chat-history-store";
import { createMcpHost } from "../io/mcp-host/mcp-host";
import { watchSkillCommands } from "../io/mcp-host/skill-commands";
import { startDragging, wireCompanionColumn } from "../io/window/geometry/companion-column";
import { excludeOwnOriginFromCorsFetch } from "../io/window/own-origin-fetch";
import { createLogger, initLogger } from "../logger";
import {
  createDelegationChipSettings,
  localStorageDelegationChipStorage,
} from "../settings/panels/delegation-chip-settings";
import {
  createMessageWindowSettings,
  localStorageMessageWindowStorage,
} from "../settings/panels/message-window-settings";
import { presetEntryFor } from "../settings/preset/active-preset";
import { isTauri } from "../tauri-env";
import { createDelegationChip } from "../ui/chips/delegation-chip";
import { reloadFromStorage as reloadLocale } from "../ui/i18n";
import { transcriptBacklog } from "../ui/message/backlog";
import { createMessagePlate } from "../ui/message/message-plate";
import { withPlateState } from "../ui/message/plate-state";
import { attachSummonKey } from "../ui/surfaces/summon-key";
import { createSurfaces } from "../ui/surfaces/surfaces";

const log = createLogger("message-bootstrap");

async function bootstrap(): Promise<void> {
  excludeOwnOriginFromCorsFetch();
  await initLogger();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) {
    throw new Error("#app mount point not found");
  }

  const disposers = createDisposers();
  const {
    boundId,
    registry: presetRegistry,
    alive,
  } = await bootCompanion("message", disposers, log);
  if (!alive) return;
  const messageWindowSettings = createMessageWindowSettings({
    storage: localStorageMessageWindowStorage(),
  });
  const bubbleDisplaySettings = createBubbleDisplaySettings({
    storage: localStorageBubbleDisplayStorage(),
  });
  const themeSettings = createThemeSettings({ storage: localStorageThemeStorage() });
  disposers.register(() => themeSettings.dispose());
  disposers.register(applyTheme({ store: themeSettings, root: document.documentElement }));
  const textSizeSettings = createTextSizeSettings({ storage: localStorageTextSizeStorage() });
  disposers.register(() => textSizeSettings.dispose());
  disposers.register(applyTextScale({ store: textSizeSettings, root: document.documentElement }));

  const bridge = createMessageBridge(undefined, { windowKind: "message" });
  const settingsBridge = createSettingsBridge(undefined, { windowKind: "message" });

  // The pet window reloads into another preset; this window reloads with it.
  const disposePresetSwitch = wirePresetSwitch({
    registry: presetRegistry,
    bridge: settingsBridge,
    boundId,
  });

  // The socket lives in the pet window; this one mirrors its state, its delegations list and its reasoning.
  const webSocketClient = createMirroredWebSocketClient({ bridge: settingsBridge });
  const delegations = createMirroredDelegations({ bridge: settingsBridge });
  const reasoning = createMirroredReasoning({ bridge: settingsBridge });

  // The pet window owns the character's name and sends it; this window shows what it last sent.
  const characterName = createMirroredName();
  const surfaces = createSurfaces({
    mount: app,
    // Tool tells stay with the character; this window draws none.
    tool: { showTool() {}, finishTool() {}, hideTool() {} },
    bubbleDisplay: () => bubbleDisplaySettings.get().mode,
    subscribeBubbleDisplay: bubbleDisplaySettings.subscribe,
    leadingButton: THINGS_LEADING_BUTTON,
    onInputOpenChange: (open) => bridge.emitControl({ op: "input-open", open }),
    reasoning,
    backlog: transcriptBacklog(
      () => readTranscriptAfterBoundary(presetEntryFor(presetRegistry.get(), boundId).id),
      characterName.get,
    ),
  });
  surfaces.el.classList.add("yui-ui--message");
  const things = surfaces.popover
    ? wireMessageThings({
        host: surfaces.popover,
        emitPick: (pick) => bridge.emitControl({ op: "things", pick }),
      })
    : null;
  surfaces.onComposingChange((composing) => bridge.emitControl({ op: "composing", composing }));
  surfaces.onSubmit((text, images, threads, skill) =>
    bridge.emitControl({ op: "submit", text, images, threads, ...(skill ? { skill } : {}) }),
  );
  const mcpHost = createMcpHost();
  disposers.register(mcpHost.dispose);
  disposers.register(watchSkillCommands(mcpHost, surfaces.setSkills));
  // Only main's window draws Thread chips, and main keeps the list.
  surfaces.onThreadRemove((thread) =>
    settingsBridge.emitThreadsAttachRequest({ op: "remove", thread }),
  );
  // The character window holds the dropped items; its × discards the token there.
  surfaces.onFileRemove((token) => bridge.emitControl({ op: "file-remove", token }));
  surfaces.onCommand((name, args) => {
    bridge.emitControl({ op: "command", name, args });
    return true;
  });
  surfaces.onStop(() => bridge.emitControl({ op: "stop" }));

  // The plate and the chip share the column's first row; the chip sits to the plate's right.
  const plateRow = document.createElement("div");
  plateRow.className = "yui-plate-row";
  surfaces.el.prepend(plateRow);
  const plate = createMessagePlate({
    mount: plateRow,
    onDock: () => bridge.emitControl({ op: "dock" }),
    startDragging: () => void startDragging("message"),
  });

  const chipCollapsed = createDelegationChipSettings({
    storage: localStorageDelegationChipStorage(),
  });
  const chip = createDelegationChip({
    mount: plateRow,
    store: delegations,
    collapsed: chipCollapsed,
    webSocketState: webSocketClient,
    // The character window owns the settings panel, and opens it on the tab the chat section is on.
    onOpenSettings: () => bridge.emitControl({ op: "open-settings" }),
  });

  wireMessageSurfaceOps({
    bridge,
    surfaces: withPlateState(plate, surfaces),
    plate,
    name: characterName,
    things,
  });

  const detachSummonKey = attachSummonKey(surfaces);

  // The settings window writes the display language into localStorage; both other windows
  // re-read it on the change signal, and again on focus where the signal is unreliable.
  const reloadShared = (): void => {
    reloadLocale();
    themeSettings.reloadFromStorage();
    textSizeSettings.reloadFromStorage();
    bubbleDisplaySettings.reloadFromStorage();
    webSocketClient.refresh();
    delegations.refresh();
    reasoning.refresh();
  };
  const unlistenSettings = settingsBridge.onSettingsChanged(reloadShared);
  window.addEventListener("focus", reloadShared);

  // The bag drains LIFO, so these register in the reverse of the order they run.
  disposers.register(disposePresetSwitch);
  disposers.register(() => bubbleDisplaySettings.dispose());
  disposers.register(() => messageWindowSettings.dispose());
  disposers.register(() => settingsBridge.dispose());
  disposers.register(() => bridge.dispose());
  disposers.register(() => reasoning.dispose());
  disposers.register(() => surfaces.dispose());
  disposers.register(() => things?.dispose());
  disposers.register(() => plateRow.remove());
  disposers.register(() => plate.dispose());
  disposers.register(
    wirePlateName({ registry: presetRegistry, plate, boundId, name: characterName }),
  );
  disposers.register(() => delegations.dispose());
  disposers.register(() => webSocketClient.dispose());
  disposers.register(() => chipCollapsed.dispose());
  disposers.register(() => chip.dispose());
  disposers.register(unlistenSettings);
  disposers.register(() => window.removeEventListener("focus", reloadShared));
  disposers.register(detachSummonKey);
  window.addEventListener("beforeunload", disposers.dispose);
  const disposeWindowWiring = isTauri()
    ? await wireCompanionColumn(
        "message",
        surfaces.el,
        messageWindowSettings.setPosition,
        disposers.isDisposed,
      )
    : () => {};
  disposers.register(disposeWindowWiring);
  if (disposers.isDisposed()) return;
  // The surface listener receives the handshake after the native window wiring settles.
  bridge.emitControl({ op: "ready" });
}

void bootstrap().catch((error) => {
  log.error("boot_failed", { error: String(error) });
});
