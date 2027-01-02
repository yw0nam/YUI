/** settings-api.test.ts — the filler emotion rows an agent reads and writes through yui.settings. */

import { describe, expect, it, vi } from "vitest";
import { changeLine } from "../../../../features/ask/ui/settings-request/change-lines";
import { fillerEmotionRows } from "../../../../settings/agent-access/filler-emotion-rows";
import { createSettingsStores } from "../../../../settings/settings-stores";
import { setLocale, t } from "../../../../ui/i18n";
import { createSettingsApi, type RequestSettings, type SettingsDecision } from "./settings-api";

function harness() {
  const stores = createSettingsStores();
  const settings = createSettingsApi({
    stores,
    request: async () => "no answer",
    rows: fillerEmotionRows(() => ({ first: "sleepy" })),
  });
  return { settings, stores };
}

describe("filler emotion rows", () => {
  it("reads the filler emotion in use and applies set, none and null for a list kind and tool", async () => {
    const { settings, stores } = harness();
    const signal = new AbortController().signal;

    expect(settings.read().voice).toMatchObject({
      filler: { emotions: { first: "sleepy", tool: "none" } },
    });

    expect(
      await settings.write(
        { voice: { filler: { emotions: { first: "sleepy", tool: "neutral" } } } },
        undefined,
        signal,
      ),
    ).toEqual({
      "voice.filler.emotions.first": "ok",
      "voice.filler.emotions.tool": "ok",
    });
    expect(stores.fillerSettings.get().customEmotions).toEqual({
      first: "sleepy",
      tool: "neutral",
    });

    await settings.write({ voice: { filler: { emotions: { first: "none" } } } }, undefined, signal);
    expect(settings.read().voice).toMatchObject({
      filler: { emotions: { first: "none", tool: "neutral" } },
    });

    await settings.write({ voice: { filler: { emotions: { first: null } } } }, undefined, signal);
    expect(stores.fillerSettings.get().customEmotions).toEqual({ tool: "neutral" });
    expect(settings.read().voice).toMatchObject({
      filler: { emotions: { first: "sleepy", tool: "neutral" } },
    });
  });

  it("refuses an unknown filler emotion word and leaves the state unchanged", async () => {
    const { settings, stores } = harness();

    expect(
      await settings.write(
        { voice: { filler: { emotions: { first: "cheerful" } } } },
        undefined,
        new AbortController().signal,
      ),
    ).toEqual({ "voice.filler.emotions.first": "error: invalid voice.filler.emotions.first" });
    expect(stores.fillerSettings.get().customEmotions).toEqual({});
  });
});

describe("noticing timing rows", () => {
  it("asks for the picture interval, applies it after Allow, refuses 10 seconds, and prints minutes", async () => {
    setLocale("en");
    const stores = createSettingsStores();
    stores.noticingTimingSettings.set({ picture_interval_ms: 3 * 60_000 });
    const path = "privacy.noticing.picture_interval_ms";
    let answer!: (decision: SettingsDecision) => void;
    const request = vi.fn<RequestSettings>(
      () =>
        new Promise<SettingsDecision>((resolve) => {
          answer = resolve;
        }),
    );
    const settings = createSettingsApi({ stores, request });
    const writing = settings.write(
      { privacy: { noticing: { picture_interval_ms: 10 * 60_000 } } },
      "see why",
      new AbortController().signal,
    );
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    const change = request.mock.calls[0]![0].changes[0]!;

    expect(change).toEqual({
      path,
      labelKey: "noticing.timing_picture_interval",
      from: 180_000,
      to: 600_000,
    });
    expect(changeLine(change)).toBe(`${t("noticing.timing_picture_interval")} (3 min → 10 min)`);
    expect(stores.noticingTimingSettings.get().picture_interval_ms).toBe(180_000);

    answer({ allow: [path] });
    expect(await writing).toEqual({ [path]: "ok" });
    expect(stores.noticingTimingSettings.get().picture_interval_ms).toBe(600_000);

    const refused = await settings.write(
      { privacy: { noticing: { picture_interval_ms: 10_000 } } },
      "too soon",
      new AbortController().signal,
    );
    expect(request).toHaveBeenCalledOnce();
    expect(refused).toEqual({
      [path]:
        "error: privacy.noticing.picture_interval_ms must be a whole number of minutes, 1 to 60, or 0 for the default",
    });
    expect(stores.noticingTimingSettings.get().picture_interval_ms).toBe(600_000);
  });
});
