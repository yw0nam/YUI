/** settings-api.test.ts — the filler emotion rows an agent reads and writes through yui.settings. */

import { describe, expect, it } from "vitest";
import { fillerEmotionRows } from "../../../../settings/agent-access/filler-emotion-rows";
import { createSettingsStores } from "../../../../settings/settings-stores";
import { createSettingsApi } from "./settings-api";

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
