/** Main alone configures the activity record at boot and on each change of its switch, pause or excluded apps. */

import type { ActivityClient } from "../../../io/activity/activity-client";
import type { NoticingSettingsStore } from "../../../settings/noticing/noticing-settings";
import type { ExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";

export function wireActivityConfigure(deps: {
  isMain: boolean;
  activity: Pick<ActivityClient, "configure">;
  noticingSettings: Pick<NoticingSettingsStore, "get" | "subscribe">;
  excludedAppsSettings: Pick<ExcludedAppsSettings, "get" | "subscribe">;
  register: (dispose: () => void) => void;
}): void {
  if (!deps.isMain) return;
  const { activity, noticingSettings, excludedAppsSettings } = deps;
  let last = { enabled: false, paused: false };
  // The shell runs commands side by side, so each configure waits for the one before and reads the settings then.
  let lastSent: Promise<unknown> = Promise.resolve();
  let waiting = false;
  const configure = (): void => {
    if (waiting) return;
    waiting = true;
    lastSent = lastSent.then(() => {
      waiting = false;
      const noticing = noticingSettings.get();
      return activity.configure({
        enabled: noticing.enabled,
        paused: noticing.paused,
        excluded: excludedAppsSettings.get(),
      });
    });
  };
  const initial = noticingSettings.get();
  last = { enabled: initial.enabled, paused: initial.paused };
  configure();
  const unsubscribeNoticing = noticingSettings.subscribe(() => {
    const noticing = noticingSettings.get();
    if (noticing.enabled === last.enabled && noticing.paused === last.paused) return;
    last = { enabled: noticing.enabled, paused: noticing.paused };
    configure();
  });
  const unsubscribeExcluded = excludedAppsSettings.subscribe(configure);
  deps.register(() => {
    unsubscribeNoticing();
    unsubscribeExcluded();
  });
}
