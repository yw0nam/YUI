/** Wires the unified chat window, tray checks and labels, ended Focus cleanup, and presentation hold that main alone owns. */

import { type StepAsideClient, wirePresentationHold } from "../../features/step-aside";
import { wireUnifiedWindow } from "../../features/unified";
import type { ReadFootprint } from "../../io/window/geometry/footprint";
import { createUnifiedWindowController } from "../../io/window/openers/unified-window";
import type { Logger } from "../../logger";
import type { RestSettingsStore } from "../../settings/rest/rest-settings";
import type { UnifiedShown } from "../../settings/unified/unified-shown";
import { createUnifiedWindowSettings } from "../../settings/unified/unified-window-settings";
import { wireTrayDnd } from "../dnd/wire-tray-dnd";
import { wireTrayLabels } from "../tray/wire-tray-labels";

export function wireMainOnly(deps: {
  register: (dispose: () => void) => void;
  unifiedShown: UnifiedShown;
  activeHours: Parameters<typeof wireTrayDnd>[0]["rest"];
  restSettings: Pick<RestSettingsStore, "start" | "end" | "clearEnded">;
  stepAside: Pick<StepAsideClient, "setPresentation">;
  stepAsidePresentationsSettings: Parameters<typeof wirePresentationHold>[0]["setting"];
  log: Logger;
  footprint?: ReadFootprint;
}): void {
  const { register, log } = deps;
  register(
    wireUnifiedWindow({
      shown: deps.unifiedShown,
      window: createUnifiedWindowController(createUnifiedWindowSettings(), deps.footprint),
    }),
  );
  register(wireTrayDnd({ rest: deps.activeHours, restSettings: deps.restSettings, log }));
  const clearEndedFocus = (): void => deps.restSettings.clearEnded();
  clearEndedFocus();
  register(deps.activeHours.subscribeRest(clearEndedFocus));
  register(wireTrayLabels({ log }));
  register(
    wirePresentationHold({
      client: deps.stepAside,
      setting: deps.stepAsidePresentationsSettings,
      log,
    }),
  );
}
