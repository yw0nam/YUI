/** Wires the Ask window's page: her face, the view linked to its owner pet window, 나중에 on a native close, the watch on its owner, theme and language. */

import { createSettingsBridge } from "../../../../io/bridge/settings-bridge";
import {
  destroyCurrentWindow,
  preventCurrentWindowClose,
} from "../../../../io/window/current-window";
import { startDragging } from "../../../../io/window/geometry/companion-column";
import { watchOwnerLabel } from "../../../../io/window/openers/companion-windows";
import {
  createTextSizeSettings,
  localStorageTextSizeStorage,
} from "../../../../settings/appearance/text-size-settings";
import {
  createThemeSettings,
  localStorageThemeStorage,
} from "../../../../settings/appearance/theme-settings";
import { presetEntryFor } from "../../../../settings/preset/active-preset";
import { readBoundPresetId } from "../../../../settings/preset/bound-preset";
import { windowLabel } from "../../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../../settings/preset/preset-registry";
import { avatarEl } from "../../../../ui/avatar/avatar";
import { reloadFromStorage as reloadLocale } from "../../../../ui/i18n";
import { applyTextScale } from "../../../../ui/theme/apply-text-scale";
import { applyTheme } from "../../../../ui/theme/apply-theme";
import { createAskBridge } from "../../io/bridge/ask-bridge";
import type { LocalAccessAnswerPort } from "../../ui/local-access-request/local-access-request-card";
import { createAskWindowView } from "../../ui/window/ask-window-view";
import { linkAskPage } from "./link-ask-page";

export async function wireAskPage(deps: {
  app: HTMLElement;
  lifecycle: { register(teardown: () => void): void; dispose(): void };
  /** Sends a folder access answer directly to Rust. */
  answerLocalAccess?: LocalAccessAnswerPort;
}): Promise<void> {
  const { register } = deps.lifecycle;
  document.documentElement.classList.add("yui-ask-page");
  const themeSettings = createThemeSettings({ storage: localStorageThemeStorage() });
  const textSizeSettings = createTextSizeSettings({ storage: localStorageTextSizeStorage() });
  const boundId = readBoundPresetId();
  const registry = createPresetRegistry();
  const owner = boundId === null ? "main" : windowLabel("pet", boundId);
  const bridge = createAskBridge(undefined, { windowKind: "ask", owner });
  const settingsBridge = createSettingsBridge(undefined, { windowKind: "ask" });
  const view = createAskWindowView({
    mount: deps.app,
    face: avatarEl(presetEntryFor(registry.get(), boundId), 32),
    startDragging: () => void startDragging("ask"),
    answerLocalAccess: deps.answerLocalAccess,
  });

  // Drains LIFO, so registered in reverse of the teardown order.
  register(() => themeSettings.dispose());
  register(() => textSizeSettings.dispose());
  register(registry.dispose);
  register(() => bridge.dispose());
  register(() => settingsBridge.dispose());
  register(() => view.dispose());
  register(linkAskPage({ bridge, view }));
  register(applyTheme({ store: themeSettings, root: document.documentElement }));
  register(applyTextScale({ store: textSizeSettings, root: document.documentElement }));
  register(
    settingsBridge.onSettingsChanged(() => {
      reloadLocale();
      themeSettings.reloadFromStorage();
      textSizeSettings.reloadFromStorage();
    }),
  );
  // Closing is not Deny: the native close leaves the cards waiting, as 나중에 does.
  register(await preventCurrentWindowClose(() => bridge.emitOp({ op: "later" })));
  // A pet window that goes without its teardown takes its Ask window with it.
  register((await watchOwnerLabel(owner, destroyCurrentWindow)).dispose);
  window.addEventListener("beforeunload", deps.lifecycle.dispose);
  await bridge.listening();
  bridge.emitOp({ op: "ready" });
}
