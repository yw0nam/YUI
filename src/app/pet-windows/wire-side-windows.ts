/** Wires the pet window's side windows: the Ask bridge, window and queue, and the Artifact window. */

import { wireArtifactWindow } from "../../features/artifacts";
import {
  askRectBesidePet,
  createAskBridge,
  createAskWindowController,
  wirePetAskWindow,
} from "../../features/ask";
import type { HoldSource } from "../../features/step-aside";
import type { SettingsBridge } from "../../io/bridge/settings-bridge";
import type { ReadFootprint } from "../../io/window/geometry/footprint";
import { openHttpsUrl } from "../../io/window/open-https-url";
import { presetIdForWindow } from "../../settings/preset/active-preset";
import type { RoutedSurfaces } from "../../ui/surfaces/surfaces-router";

export function wireSideWindows(deps: {
  bound?: boolean;
  surfaces: Pick<RoutedSurfaces, "setAsks" | "askChipSlot">;
  name: () => string;
  away: HoldSource<boolean>;
  onSessionReset: SettingsBridge["onSessionReset"];
  register: (dispose: () => void) => void;
  footprint?: ReadFootprint;
}): {
  askWindow: ReturnType<typeof createAskWindowController>;
  asks: ReturnType<typeof wirePetAskWindow>;
  artifactWindow: ReturnType<typeof wireArtifactWindow>;
} {
  const { surfaces, register } = deps;
  const askBridge = createAskBridge(undefined, { windowKind: "pet" });
  register(askBridge.dispose);
  const askWindow = createAskWindowController({
    presetId: deps.bound ? presetIdForWindow() : null,
    rect: (height) => askRectBesidePet(height, deps.footprint),
    bridge: askBridge,
    away: deps.away,
  });
  register(askWindow.dispose);
  const asks = wirePetAskWindow({
    surfaces,
    bridge: askBridge,
    window: askWindow,
    name: deps.name,
  });
  register(asks.dispose);
  const artifactWindow = wireArtifactWindow({
    presetId: deps.bound ? presetIdForWindow() : null,
    name: deps.name,
    chipMount: surfaces.askChipSlot,
    openUrl: openHttpsUrl,
    avoid: async () => {
      if (!askWindow.isOpen()) return null;
      const rect = await askRectBesidePet(1, deps.footprint);
      return { side: rect.side, rect: { x: rect.x, width: rect.width } };
    },
    away: deps.away,
    footprint: deps.footprint,
  });
  register(artifactWindow.dispose);
  register(deps.onSessionReset(() => artifactWindow.clearHistory()));
  return { askWindow, asks, artifactWindow };
}
