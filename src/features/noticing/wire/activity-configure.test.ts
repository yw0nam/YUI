/** The configure calls main sends to the record, over a shell that answers when told. */

import { expect, it, vi } from "vitest";
import type { ActivityClient } from "../../../io/activity/activity-client";
import { createDecisionKeySettings } from "../../../settings/noticing/decision-key-settings";
import { createNoticingSettings } from "../../../settings/noticing/noticing-settings";
import { createExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import { wireActivityConfigure } from "./activity-configure";

it("sends the next configuration after the last one was applied, with the settings as they are then", async () => {
  const answers: (() => void)[] = [];
  const configure = vi.fn(
    (_input: Parameters<ActivityClient["configure"]>[0]) =>
      new Promise<never>((resolve) => answers.push(() => resolve(undefined as never))),
  );
  const excludedAppsSettings = createExcludedAppsSettings();
  wireActivityConfigure({
    isMain: true,
    activity: { configure },
    noticingSettings: createNoticingSettings({ keys: createDecisionKeySettings() }),
    excludedAppsSettings,
    register: () => {},
  });
  await vi.waitFor(() => expect(configure).toHaveBeenCalledOnce());

  excludedAppsSettings.set(["Slack"]);
  excludedAppsSettings.set(["Slack", "Bank"]);
  await Promise.resolve();
  expect(configure).toHaveBeenCalledOnce();

  answers[0]!();
  await vi.waitFor(() => expect(configure).toHaveBeenCalledTimes(2));
  expect(configure.mock.calls[1]![0].excluded).toEqual(["Slack", "Bank"]);
});
