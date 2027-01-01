// @vitest-environment jsdom
/** noticing-settings.test.ts — the noticing switch, its per-provider keys, and the one-time question flag. */

import { beforeEach, describe, expect, it } from "vitest";
import { createSettingsStores } from "../settings-stores";
import { createDecisionKeySettings } from "./decision-key-settings";
import { createNoticingSettings } from "./noticing-settings";

beforeEach(() => {
  localStorage.clear();
});

describe("noticingSettings", () => {
  it("starts off with Google and refuses to enable until the chosen provider's key is accepted", () => {
    const { noticingSettings } = createSettingsStores();

    expect(noticingSettings.get()).toEqual({
      enabled: false,
      paused: false,
      sendConversation: false,
      sendWindowImage: false,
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

  it("sends no conversation until its switch is turned on, and keeps the switch, provider, address and pause for a later window", () => {
    const { noticingSettings } = createSettingsStores();
    expect(noticingSettings.get().sendConversation).toBe(false);

    noticingSettings.setSendConversation(true);
    noticingSettings.setProvider("alibaba");
    noticingSettings.setAddress("alibaba", "https://ws-example.ap-southeast-1.maas.aliyuncs.com");
    noticingSettings.setPaused(true);

    expect(createSettingsStores().noticingSettings.get()).toMatchObject({
      sendConversation: true,
      provider: "alibaba",
      address: { google: "", alibaba: "https://ws-example.ap-southeast-1.maas.aliyuncs.com" },
      paused: true,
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

  it("reads a stored value without the window-picture switch as off, and keeps the one-time set-up mark after turning it off", () => {
    const stored = {
      enabled: false,
      paused: false,
      sendConversation: false,
      provider: "google",
      address: { google: "", alibaba: "" },
      accepted: { google: false, alibaba: false },
    };
    const old = createNoticingSettings({
      keys: createDecisionKeySettings(),
      storage: { load: () => stored as never, save: () => {} },
    });
    expect(old.get().sendWindowImage).toBe(false);

    const { noticingSettings } = createSettingsStores();
    noticingSettings.setSendWindowImage(true);
    expect(noticingSettings.get().windowImageSetUp).toBe(true);
    noticingSettings.setSendWindowImage(false);
    expect(createSettingsStores().noticingSettings.get()).toMatchObject({
      sendWindowImage: false,
      windowImageSetUp: true,
    });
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
});

describe("decisionKeySettings", () => {
  it("keeps one key per provider", () => {
    const { decisionKeySettings } = createSettingsStores();

    decisionKeySettings.google.setApiKey(" google-key ");
    decisionKeySettings.alibaba.setApiKey("alibaba-key");

    const fresh = createSettingsStores().decisionKeySettings;
    expect(fresh.google.get().apiKey).toBe("google-key");
    expect(fresh.alibaba.get().apiKey).toBe("alibaba-key");
  });
});

describe("noticingAskedSettings", () => {
  it("starts unset and keeps its switch", () => {
    const stores = createSettingsStores();

    expect(stores.noticingAskedSettings.get()).toEqual({ enabled: false });
    stores.noticingAskedSettings.setEnabled(true);
    expect(stores.noticingAskedSettings.get()).toEqual({ enabled: true });
  });
});
