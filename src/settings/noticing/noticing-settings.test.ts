// @vitest-environment jsdom
/** noticing-settings.test.ts — the noticing switch, its per-provider keys, and the one-time question flag. */

import { beforeEach, describe, expect, it } from "vitest";
import { broadcastSyncStores, createSettingsStores, reloadSyncStores } from "../settings-stores";

beforeEach(() => {
  localStorage.clear();
});

describe("noticingSettings", () => {
  it("starts off with Google and refuses to enable until the chosen provider's key is accepted", () => {
    const { noticingSettings } = createSettingsStores();

    expect(noticingSettings.get()).toEqual({
      enabled: false,
      paused: false,
      provider: "google",
      address: { google: "", alibaba: "" },
      accepted: { google: false, alibaba: false },
    });

    noticingSettings.setEnabled(true);
    expect(noticingSettings.get().enabled).toBe(false);
    noticingSettings.setAccepted("google", true);
    noticingSettings.setEnabled(true);
    expect(noticingSettings.get().enabled).toBe(true);
  });

  it("loads a stored object with the old conversation field as if it were absent, and writes none", () => {
    const stored = {
      enabled: true,
      paused: true,
      sendConversation: true,
      provider: "alibaba",
      address: { google: "", alibaba: "https://ws-example.ap-southeast-1.maas.aliyuncs.com" },
      accepted: { google: false, alibaba: true },
    };
    localStorage.setItem("yui.noticing", JSON.stringify(stored));
    const { noticingSettings } = createSettingsStores();

    expect(noticingSettings.get()).toEqual({
      enabled: true,
      paused: true,
      provider: "alibaba",
      address: { google: "", alibaba: "https://ws-example.ap-southeast-1.maas.aliyuncs.com" },
      accepted: { google: false, alibaba: true },
      setUp: true,
    });
    noticingSettings.setPaused(false);
    expect(JSON.parse(localStorage.getItem("yui.noticing") ?? "null")).toEqual({
      enabled: true,
      paused: false,
      provider: "alibaba",
      address: { google: "", alibaba: "https://ws-example.ap-southeast-1.maas.aliyuncs.com" },
      accepted: { google: false, alibaba: true },
      setUp: true,
    });
  });

  it("clears a provider's accepted key when its key or address changes, and keeps the other provider's", () => {
    const { noticingSettings, decisionKeySettings } = createSettingsStores();

    noticingSettings.setAccepted("google", true);
    noticingSettings.setAccepted("alibaba", true);
    decisionKeySettings.google.setApiKey("google-key");
    expect(noticingSettings.get().accepted).toEqual({ google: true, alibaba: true });

    noticingSettings.setKey("google", "google-key-2");
    expect(noticingSettings.get().accepted).toEqual({ google: false, alibaba: true });
    expect(decisionKeySettings.google.get().apiKey).toBe("google-key-2");

    noticingSettings.setAddress("alibaba", " https://ws-example.ap-southeast-1.maas.aliyuncs.com ");
    expect(noticingSettings.get().accepted).toEqual({ google: false, alibaba: false });
    expect(noticingSettings.get().address.alibaba).toBe(
      "https://ws-example.ap-southeast-1.maas.aliyuncs.com",
    );

    noticingSettings.setAccepted("alibaba", true);
    noticingSettings.setAddress("alibaba", "https://ws-example.ap-southeast-1.maas.aliyuncs.com");
    expect(noticingSettings.get().accepted.alibaba).toBe(true);
  });

  it("keeps an acceptance when another window reloads in either order", () => {
    for (const order of [
      ["noticingSettings", "decisionKeySettings"],
      ["decisionKeySettings", "noticingSettings"],
    ] as const) {
      localStorage.clear();
      const first = createSettingsStores();
      const second = createSettingsStores();
      first.decisionKeySettings.google.setApiKey("google-key");
      first.noticingSettings.setAccepted("google", true);
      first.noticingSettings.setEnabled(true);
      for (const name of order) {
        if (name === "noticingSettings") second.noticingSettings.reloadFromStorage();
        else second.decisionKeySettings.reloadFromStorage();
      }
      expect(second.noticingSettings.get().accepted.google).toBe(true);
      expect(second.noticingSettings.get().enabled).toBe(true);
    }
  });

  it("keeps fields written by another window when a stale instance writes", () => {
    const first = createSettingsStores();
    const second = createSettingsStores();

    first.noticingSettings.setProvider("alibaba");
    second.noticingSettings.setPaused(true);
    first.noticingSettings.reloadFromStorage();

    expect(first.noticingSettings.get().provider).toBe("alibaba");
    expect(second.noticingSettings.get().paused).toBe(true);
  });

  it("remembers that it was turned on once, also after it is turned off and in a later window", () => {
    const { noticingSettings } = createSettingsStores();
    noticingSettings.setAccepted("google", true);
    expect(noticingSettings.get()).not.toHaveProperty("setUp");

    noticingSettings.setEnabled(true);
    noticingSettings.setEnabled(false);

    expect(createSettingsStores().noticingSettings.get()).toMatchObject({
      enabled: false,
      setUp: true,
    });
  });

  it("unpauses when remembering is turned on", () => {
    const { noticingSettings } = createSettingsStores();
    noticingSettings.setAccepted("google", true);
    noticingSettings.setEnabled(true);
    noticingSettings.setPaused(true);
    noticingSettings.setEnabled(false);
    noticingSettings.setEnabled(true);

    expect(noticingSettings.get().paused).toBe(false);
  });

  it("forgets the last answer when the provider, key or address changes", () => {
    const { noticingSettings, decisionHealthSettings } = createSettingsStores();
    noticingSettings.setAccepted("google", true);

    decisionHealthSettings.set({ kind: "refused" });
    noticingSettings.setKey("google", "key-2");
    expect(decisionHealthSettings.get()).toEqual({ kind: "ok" });

    decisionHealthSettings.set({ kind: "unreachable" });
    noticingSettings.setProvider("alibaba");
    expect(decisionHealthSettings.get()).toEqual({ kind: "ok" });

    decisionHealthSettings.set({ kind: "refused" });
    noticingSettings.setAddress("alibaba", "https://ws-example.ap-southeast-1.maas.aliyuncs.com");
    expect(decisionHealthSettings.get()).toEqual({ kind: "ok" });
  });

  it("hides an excluded app from observed windows only while noticing is on", () => {
    const { noticingSettings, excludedAppsSettings } = createSettingsStores();
    excludedAppsSettings.add("Slack");

    expect(noticingSettings.hidesApp?.(excludedAppsSettings, "Slack")).toBe(false);
    noticingSettings.setAccepted("google", true);
    noticingSettings.setEnabled(true);
    expect(noticingSettings.hidesApp?.(excludedAppsSettings, "Slack")).toBe(true);
    expect(noticingSettings.hidesApp?.(excludedAppsSettings, "slack")).toBe(true);
    expect(noticingSettings.hidesApp?.(excludedAppsSettings, "Notes")).toBe(false);
  });

  it("keeps the chosen provider, address and pause under yui.noticing", () => {
    const { noticingSettings } = createSettingsStores();

    noticingSettings.setProvider("alibaba");
    noticingSettings.setAddress("alibaba", "https://ws-example.ap-southeast-1.maas.aliyuncs.com");
    noticingSettings.setPaused(true);

    expect(JSON.parse(localStorage.getItem("yui.noticing") ?? "null")).toEqual({
      enabled: false,
      paused: true,
      provider: "alibaba",
      address: { google: "", alibaba: "https://ws-example.ap-southeast-1.maas.aliyuncs.com" },
      accepted: { google: false, alibaba: false },
    });
  });
});

describe("decisionKeySettings", () => {
  it("keeps one key per provider under its own storage key", () => {
    const { decisionKeySettings } = createSettingsStores();

    decisionKeySettings.google.setApiKey(" google-key ");
    decisionKeySettings.alibaba.setApiKey("alibaba-key");

    expect(decisionKeySettings.google.get().apiKey).toBe("google-key");
    expect(decisionKeySettings.alibaba.get().apiKey).toBe("alibaba-key");
    expect(JSON.parse(localStorage.getItem("yui.decision-key.google") ?? "null")).toEqual({
      apiKey: "google-key",
    });
    expect(JSON.parse(localStorage.getItem("yui.decision-key.alibaba") ?? "null")).toEqual({
      apiKey: "alibaba-key",
    });
  });
});

describe("noticingAskedSettings", () => {
  it("starts unset and stays window-local", () => {
    const stores = createSettingsStores();

    expect(stores.noticingAskedSettings.get()).toEqual({ enabled: false });
    expect(broadcastSyncStores(stores)).not.toContain(stores.noticingAskedSettings);
    expect(reloadSyncStores(stores)).not.toContain(stores.noticingAskedSettings);
    stores.noticingAskedSettings.setEnabled(true);
    expect(stores.noticingAskedSettings.get()).toEqual({ enabled: true });
  });
});
