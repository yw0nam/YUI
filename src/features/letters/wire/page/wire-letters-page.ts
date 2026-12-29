/** Wires the Letters window's page: the sheet over this preset's letter store, its bridge to the pet window, native close, the watch on its owner, theme and language. */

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
import {
  createLettersStore,
  localStorageLetters,
} from "../../../../settings/letters/letters-store";
import { presetEntryFor, presetNameFor } from "../../../../settings/preset/active-preset";
import { readBoundPresetId } from "../../../../settings/preset/bound-preset";
import { windowLabel } from "../../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../../settings/preset/preset-registry";
import { avatarEl } from "../../../../ui/avatar/avatar";
import { reloadFromStorage as reloadLocale } from "../../../../ui/i18n";
import { applyTextScale } from "../../../../ui/theme/apply-text-scale";
import { applyTheme } from "../../../../ui/theme/apply-theme";
import { createLettersBridge } from "../../io/bridge/letters-bridge";
import { createLettersSheet } from "../../ui/sheet/letters-sheet";

export async function wireLettersPage(deps: {
  app: HTMLElement;
  lifecycle: { register(teardown: () => void): void; dispose(): void };
}): Promise<void> {
  const { register } = deps.lifecycle;
  document.documentElement.classList.add("yui-letters-page");
  const themeSettings = createThemeSettings({ storage: localStorageThemeStorage() });
  const textSizeSettings = createTextSizeSettings({ storage: localStorageTextSizeStorage() });
  const letters = createLettersStore({ storage: localStorageLetters() });
  const boundId = readBoundPresetId();
  const registry = createPresetRegistry();
  const owner = boundId === null ? "main" : windowLabel("pet", boundId);
  const bridge = createLettersBridge(undefined, { windowKind: "letters", owner });
  const settingsBridge = createSettingsBridge(undefined, { windowKind: "letters" });
  const sheet = createLettersSheet(deps.app, {
    letters,
    face: avatarEl(presetEntryFor(registry.get(), boundId), 16),
    name: () => presetNameFor(registry.get(), boundId),
    now: Date.now,
    startDragging: () => void startDragging("letters"),
    actions: {
      read(ref) {
        bridge.emitOp({ op: "read", id: ref.id, written_at: ref.written_at });
      },
      throwAway(ref) {
        bridge.emitOp({ op: "throw_away", id: ref.id, written_at: ref.written_at });
      },
      close() {
        bridge.emitOp({ op: "close" });
      },
      openThings() {
        bridge.emitOp({ op: "open_things" });
      },
    },
    onHeight(px) {
      bridge.emitOp({ op: "height", px });
    },
  });

  // Drains LIFO, so registered in reverse of the teardown order.
  register(() => themeSettings.dispose());
  register(() => textSizeSettings.dispose());
  register(() => letters.dispose());
  register(registry.dispose);
  register(() => bridge.dispose());
  register(() => settingsBridge.dispose());
  register(() => sheet.dispose());
  register(
    bridge.onEnter((at) => {
      sheet.enter({ side: at.side, ...(at.resume ? { resume: true } : {}) });
    }),
  );
  register(bridge.onLeave(() => sheet.leave()));
  register(applyTheme({ store: themeSettings, root: document.documentElement }));
  register(applyTextScale({ store: textSizeSettings, root: document.documentElement }));
  register(
    settingsBridge.onSettingsChanged(() => {
      reloadLocale();
      themeSettings.reloadFromStorage();
      textSizeSettings.reloadFromStorage();
      letters.reloadFromStorage();
      sheet.refresh();
    }),
  );
  register(await preventCurrentWindowClose(() => bridge.emitOp({ op: "close" })));
  register((await watchOwnerLabel(owner, destroyCurrentWindow)).dispose);
  window.addEventListener("beforeunload", deps.lifecycle.dispose);
  await bridge.listening();
  bridge.emitOp({ op: "ready" });
}
