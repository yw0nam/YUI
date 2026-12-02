/** Wires the Ask window's page: her face, the view linked to its owner pet window, its content height, 나중에 on a native close, theme and language. */

import { createAskBridge } from "../../io/bridge/ask/ask-bridge";
import { createSettingsBridge } from "../../io/bridge/settings-bridge";
import { destroyCurrentWindow, preventCurrentWindowClose } from "../../io/window/current-window";
import { watchOwner } from "../../io/window/openers/companion-windows";
import {
  createTextSizeSettings,
  localStorageTextSizeStorage,
} from "../../settings/appearance/text-size-settings";
import {
  createThemeSettings,
  localStorageThemeStorage,
} from "../../settings/appearance/theme-settings";
import { presetEntryFor } from "../../settings/preset/active-preset";
import { readBoundPresetId } from "../../settings/preset/bound-preset";
import { windowLabel } from "../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../settings/preset/preset-registry";
import { createAskWindowView } from "../../ui/ask-window/ask-window-view";
import { reloadFromStorage as reloadLocale } from "../../ui/i18n";
import { applyTextScale } from "../../ui/theme/apply-text-scale";
import { applyTheme } from "../../ui/theme/apply-theme";
import { avatarEl } from "../../ui/unified/avatar";
import type { Disposers } from "../disposers";
import { linkAskPage } from "./link-ask-page";

export async function wireAskPage(deps: { app: HTMLElement; lifecycle: Disposers }): Promise<void> {
  const { register } = deps.lifecycle;
  document.documentElement.classList.add("yui-ask-page");
  const themeSettings = createThemeSettings({ storage: localStorageThemeStorage() });
  const textSizeSettings = createTextSizeSettings({ storage: localStorageTextSizeStorage() });
  const boundId = readBoundPresetId();
  const registry = createPresetRegistry();
  const bridge = createAskBridge(undefined, {
    windowKind: "ask",
    owner: boundId === null ? "main" : windowLabel("pet", boundId),
  });
  const settingsBridge = createSettingsBridge(undefined, { windowKind: "ask" });
  const view = createAskWindowView({
    mount: deps.app,
    face: avatarEl(presetEntryFor(registry.get(), boundId), 32),
  });
  // The owner sizes the window to the page once its cards show.
  let reported = 0;
  const height = new ResizeObserver(() => {
    const px = deps.app.offsetHeight;
    if (view.el.hidden || px === reported) return;
    reported = px;
    bridge.emitOp({ op: "height", px });
  });
  height.observe(deps.app);

  // Drains LIFO, so registered in reverse of the teardown order.
  register(() => themeSettings.dispose());
  register(() => textSizeSettings.dispose());
  register(registry.dispose);
  register(() => bridge.dispose());
  register(() => settingsBridge.dispose());
  register(() => view.dispose());
  register(() => height.disconnect());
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
  // A bound pet window that goes without its teardown takes its Ask window with it.
  if (boundId !== null) register((await watchOwner(boundId, destroyCurrentWindow)).dispose);
  window.addEventListener("beforeunload", deps.lifecycle.dispose);
  await bridge.listening();
  bridge.emitOp({ op: "ready" });
}
