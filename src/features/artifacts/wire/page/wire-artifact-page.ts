/** Wires the Artifact window's page: zero-privilege view linked to its owner pet window, theme, language, Escape/native close, and owner watch. */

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
import { readBoundPresetId } from "../../../../settings/preset/bound-preset";
import { windowLabel } from "../../../../settings/preset/pet-windows";
import { reloadFromStorage as reloadLocale } from "../../../../ui/i18n";
import { applyTextScale } from "../../../../ui/theme/apply-text-scale";
import { applyTheme } from "../../../../ui/theme/apply-theme";
import { createArtifactBridge } from "../../io/bridge/artifact-bridge";
import { createArtifactWindowView } from "../../ui/window/artifact-window-view";

export async function wireArtifactPage(deps: {
  app: HTMLElement;
  lifecycle: { register(teardown: () => void): void; dispose(): void };
}): Promise<void> {
  const { register } = deps.lifecycle;
  document.documentElement.classList.add("yui-artifact-page");
  const themeSettings = createThemeSettings({ storage: localStorageThemeStorage() });
  const textSizeSettings = createTextSizeSettings({ storage: localStorageTextSizeStorage() });
  const boundId = readBoundPresetId();
  const owner = boundId === null ? "main" : windowLabel("pet", boundId);
  const bridge = createArtifactBridge(undefined, { windowKind: "artifact", owner });
  const settingsBridge = createSettingsBridge(undefined, { windowKind: "artifact" });
  const view = createArtifactWindowView({
    mount: deps.app,
    startDragging: () => void startDragging("artifact"),
  });

  let currentGeneration = 0;

  register(() => themeSettings.dispose());
  register(() => textSizeSettings.dispose());
  register(() => bridge.dispose());
  register(() => settingsBridge.dispose());
  register(() => view.dispose());
  register(
    bridge.onShow((payload) => {
      currentGeneration = payload.generation;
      view.show(payload);
    }),
  );
  register(bridge.onEnter(view.enter));
  register(bridge.onClose(view.close));
  register(view.onClose((generation) => bridge.emitOp({ op: "close", generation })));
  register(
    view.onPresented((generation, version) =>
      bridge.emitOp({ op: "presented", generation, version }),
    ),
  );
  register(
    view.onOpenLink((generation, version, linkId) =>
      bridge.emitOp({ op: "open_link", generation, version, linkId }),
    ),
  );
  register(applyTheme({ store: themeSettings, root: document.documentElement }));
  register(applyTextScale({ store: textSizeSettings, root: document.documentElement }));
  register(
    settingsBridge.onSettingsChanged(() => {
      reloadLocale();
      themeSettings.reloadFromStorage();
      textSizeSettings.reloadFromStorage();
    }),
  );
  register(
    await preventCurrentWindowClose(() =>
      bridge.emitOp({ op: "close", generation: currentGeneration }),
    ),
  );
  register((await watchOwnerLabel(owner, destroyCurrentWindow)).dispose);
  window.addEventListener("beforeunload", deps.lifecycle.dispose);
  await bridge.listening();
  bridge.emitOp({ op: "ready" });
}
