// @vitest-environment jsdom

/**
 * settings-stores.test.ts — localStorage-backed settings store factory.
 *
 * Pins createSettingsStores' complete store bag and reactive store interface.
 */

import { describe, expect, it, vi } from "vitest";
import type { ClampedIntSettingsStore, FlagSettingsStore } from "./persisted-store";
import {
  broadcastSyncStores,
  createSettingsStores,
  reloadSyncStores,
  SYNC_MODE,
} from "./settings-stores";

describe("createSettingsStores", () => {
  it("returns every settings store", () => {
    const stores = createSettingsStores();

    expect(Object.keys(stores)).toEqual([
      "screenshotSettings",
      "ttsSettings",
      "oneVoiceSettings",
      "sttSettings",
      "idleThrottleSettings",
      "stepAsidePresentationsSettings",
      "proactiveSettings",
      "scheduleSettings",
      "workflowSettings",
      "screenSettings",
      "screenKnobSettings",
      "agentNotifySettings",
      "presenceSettings",
      "proactiveGapSettings",
      "lipsyncSettings",
      "vadSettings",
      "agentSettings",
      "userNameSettings",
      "themeSettings",
      "threadTurnsSettings",
      "threadReactionsSettings",
      "restSettings",
      "threadReactionThresholdsSettings",
      "textSizeSettings",
      "fillerSettings",
      "ttsParamsSettings",
      "activeHoursSettings",
      "basePaceSettings",
      "readingsSettings",
      "bubbleDisplaySettings",
      "messageWindowSettings",
      "endpointsSettings",
      "chatKeySettings",
      "sttKeySettings",
      "sttServerSettings",
      "ttsKeySettings",
      "cameraSettings",
      "gazeSettings",
      "toolPanelsSettings",
      "reactionMarksSettings",
      "mouthTapeSettings",
      "dominantHandSettings",
      "climbSettings",
      "fallSettings",
      "entranceSettings",
      "hintSettings",
      "loginQuestionSettings",
      "thingsPointerSettings",
      "guardrailsSettings",
      "userMotions",
      "motionSettings",
      "relationsSwitch",
      "moodSwitch",
      "unifiedChatSwitch",
      "lastTogetherSettings",
      "contextWordingSettings",
      "playfulReactionsSettings",
      "windowPushOtherAppsSettings",
      "excludedAppsSettings",
      "pushToTalkSettings",
      "noticingSettings",
      "noticingTimingSettings",
      "decisionKeySettings",
      "decisionHealthSettings",
      "speakingReasonsSettings",
      "noticingAskedSettings",
    ]);
  });

  it("returns reactive stores", () => {
    const stores = createSettingsStores();

    for (const store of Object.values(stores)) {
      expect(typeof store.get).toBe("function");
    }
  });

  it.each([
    ["ttsSettings", "yui.tts", true, false],
    ["sttSettings", "yui.stt", false, true],
    ["gazeSettings", "yui.gaze", true, false],
    ["toolPanelsSettings", "yui.tool-panels", true, false],
    ["reactionMarksSettings", "yui.reaction-marks", true, false],
    ["mouthTapeSettings", "yui.mouth-tape", true, false],
    ["climbSettings", "yui.climb", true, false],
    ["fallSettings", "yui.fall", true, false],
    ["entranceSettings", "yui.entrance", true, false],
    ["hintSettings", "yui.hint", false, true],
    ["loginQuestionSettings", "yui.login-question", false, true],
    ["thingsPointerSettings", "yui.things-pointer", false, true],
    ["idleThrottleSettings", "yui.idle-throttle", true, false],
    ["presenceSettings", "yui.presence", 180000, 200000],
    ["proactiveGapSettings", "yui.proactive-pacer-gap", 600000, 0],
    ["relationsSwitch", "yui.relations-enabled", true, false],
    ["moodSwitch", "yui.mood-enabled", true, false],
    ["unifiedChatSwitch", "yui.unified-chat", false, true],
  ] as const)("binds %s to %s with default %s", (storeName, key, defaultValue, nextValue) => {
    localStorage.clear();
    const store = createSettingsStores()[storeName] as FlagSettingsStore | ClampedIntSettingsStore;
    const state = store.get();

    if ("enabled" in state) {
      expect(state.enabled).toBe(defaultValue);
      (store as FlagSettingsStore).setEnabled(nextValue as boolean);
      expect(localStorage.getItem(key)).toBe(JSON.stringify({ enabled: nextValue }));
    } else {
      expect(state.value).toBe(defaultValue);
      (store as ClampedIntSettingsStore).set(nextValue as number);
      expect(localStorage.getItem(key)).toBe(JSON.stringify({ value: nextValue }));
    }
    expect(localStorage.length).toBe(1);
    localStorage.clear();
  });

  it("binds threadReactionsSettings to yui.thread-reactions, on by default", () => {
    localStorage.clear();
    const store = createSettingsStores().threadReactionsSettings;

    expect(store.get()).toEqual({ enabled: true });
    store.setEnabled(false);
    expect(localStorage.getItem("yui.thread-reactions")).toBe(JSON.stringify({ enabled: false }));
    localStorage.clear();
  });

  it("binds stepAsidePresentationsSettings to yui.step-aside-presentations, on by default", () => {
    localStorage.clear();
    const store = createSettingsStores().stepAsidePresentationsSettings;

    expect(store).toBeDefined();
    expect(store.get()).toEqual({ enabled: true });
    store.setEnabled(false);
    expect(localStorage.getItem("yui.step-aside-presentations")).toBe(
      JSON.stringify({ enabled: false }),
    );
    localStorage.clear();
  });

  it("binds playfulReactionsSettings to yui.playful-reactions, on by default", () => {
    localStorage.clear();
    const store = createSettingsStores().playfulReactionsSettings;

    expect(store.get()).toEqual({ enabled: true });
    store.setEnabled(false);
    expect(localStorage.getItem("yui.playful-reactions")).toBe(JSON.stringify({ enabled: false }));
    localStorage.clear();
  });

  it("binds excludedAppsSettings to yui.excluded-apps, empty by default", () => {
    localStorage.clear();
    const store = createSettingsStores().excludedAppsSettings;

    expect(store.get()).toEqual([]);
    store.add(" Slack ");
    expect(store.get()).toEqual(["Slack"]);
    expect(JSON.parse(localStorage.getItem("yui.excluded-apps") ?? "null")).toEqual(["Slack"]);
    localStorage.clear();
  });

  it("broadcasts the playful reactions switch and excluded-apps list across windows", () => {
    localStorage.clear();
    const settingsWindow = createSettingsStores();
    const otherWindow = createSettingsStores();
    expect(broadcastSyncStores(otherWindow)).toContain(otherWindow.playfulReactionsSettings);
    expect(broadcastSyncStores(otherWindow)).toContain(otherWindow.excludedAppsSettings);

    otherWindow.playfulReactionsSettings.setEnabled(false);
    otherWindow.excludedAppsSettings.add("Blender");
    for (const store of reloadSyncStores(settingsWindow)) store.reloadFromStorage();

    expect(settingsWindow.playfulReactionsSettings.get()).toEqual({ enabled: false });
    expect(settingsWindow.excludedAppsSettings.get()).toEqual(["Blender"]);
    localStorage.clear();
  });

  it("defaults the filler language to the app locale", () => {
    localStorage.clear();

    expect(createSettingsStores({ locale: "en" }).fillerSettings.get().language).toBe("en");

    localStorage.clear();
  });

  // bootstrap() registers teardown by iterating the returned bag, so every value must be disposable.
  it("returns disposable stores", () => {
    const stores = createSettingsStores();

    for (const [name, store] of Object.entries(stores)) {
      expect(typeof store.dispose, `${name}.dispose`).toBe("function");
    }
  });

  // Totality is already a compile error via Record<keyof SettingsStores, SyncMode>; this pins the
  // table to the bag's order so the two stay readable side by side.
  it("declares a sync mode for every settings store, in bag order", () => {
    expect(Object.keys(SYNC_MODE)).toEqual(Object.keys(createSettingsStores()));
  });

  it("broadcasts gaze and camera settings", () => {
    const stores = createSettingsStores();
    const broadcastStores = broadcastSyncStores(stores);

    expect(broadcastStores).toContain(stores.gazeSettings);
    expect(broadcastStores).toContain(stores.cameraSettings);
  });

  it("broadcasts the relations and unified-chat switches so a settings-window toggle reaches the pet window", () => {
    const stores = createSettingsStores();

    expect(broadcastSyncStores(stores)).toContain(stores.relationsSwitch);
    expect(broadcastSyncStores(stores)).toContain(stores.unifiedChatSwitch);
  });

  it("broadcasts the tool panels switch so a settings-window toggle reaches the pet window", () => {
    const stores = createSettingsStores();

    expect(broadcastSyncStores(stores)).toContain(stores.toolPanelsSettings);
  });

  it("keeps the dominant hand per character and broadcasts it", () => {
    localStorage.clear();
    const presets = (active: string) =>
      JSON.stringify({
        active,
        list: [
          { id: "default", name: "default" },
          { id: "ab12cd34", name: "Second" },
        ],
      });
    localStorage.setItem("yui.presets", presets("ab12cd34"));
    createSettingsStores().dominantHandSettings.setHand("left");

    const sameCharacter = createSettingsStores();

    expect(sameCharacter.dominantHandSettings.get()).toEqual({ hand: "left" });
    expect(broadcastSyncStores(sameCharacter)).toContain(sameCharacter.dominantHandSettings);

    localStorage.setItem("yui.presets", presets("default"));

    expect(createSettingsStores().dominantHandSettings.get()).toEqual({ hand: "right" });
    localStorage.clear();
  });

  it("broadcasts the thread-reactions switch so a settings-window toggle reaches the pet window", () => {
    const stores = createSettingsStores();

    expect(broadcastSyncStores(stores)).toContain(stores.threadReactionsSettings);
  });

  it("broadcasts the motion stores so every window shares the same catalog and settings", () => {
    const stores = createSettingsStores();
    const broadcast = broadcastSyncStores(stores);

    expect(broadcast).toContain(stores.motionSettings);
    expect(broadcast).toContain(stores.userMotions);
  });

  it("broadcasts context-wording overrides so pet windows pick up DevTools edits", () => {
    const stores = createSettingsStores();

    expect(broadcastSyncStores(stores)).toContain(stores.contextWordingSettings);
  });

  it("broadcasts the text size and persists it under yui.text-size", () => {
    localStorage.clear();
    const stores = createSettingsStores();

    stores.textSizeSettings.setScale(1.25);

    expect(broadcastSyncStores(stores)).toContain(stores.textSizeSettings);
    expect(localStorage.getItem("yui.text-size")).toBe(JSON.stringify({ scale: 1.25 }));
    localStorage.clear();
  });

  it("broadcasts the bubble display mode and persists it under yui.bubble-display", () => {
    localStorage.clear();
    const stores = createSettingsStores();

    expect(Object.keys(stores)).toContain("bubbleDisplaySettings");
    expect(stores.bubbleDisplaySettings.get()).toEqual({ mode: "recede" });
    stores.bubbleDisplaySettings.setMode("voice_only");

    expect(broadcastSyncStores(stores)).toContain(stores.bubbleDisplaySettings);
    expect(localStorage.getItem("yui.bubble-display")).toBe(JSON.stringify({ mode: "voice_only" }));
    localStorage.clear();
  });

  it("persists the per-character motion settings under yui.motion_settings", () => {
    localStorage.clear();
    const stores = createSettingsStores();

    stores.motionSettings.setOverride("happy", "cli1");

    expect(JSON.parse(localStorage.getItem("yui.motion_settings") ?? "null")).toEqual({
      clipOverrides: { happy: "cli1" },
      addedVariants: {},
      disabledVariants: {},
      agentDisabled: [],
    });
    localStorage.clear();
  });

  it("persists the custom motion library under yui.user_motions", () => {
    localStorage.clear();
    const stores = createSettingsStores();

    stores.userMotions.add(
      [{ clipId: "cli1", file: "/app/motions/cli1.vrma", fileName: "wave.vrma" }],
      [],
    );

    expect(JSON.parse(localStorage.getItem("yui.user_motions") ?? "null")).toEqual({
      clips: [{ clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" }],
    });
    localStorage.clear();
  });

  it("broadcasts the STT server so another window's write reaches an open settings window", () => {
    localStorage.clear();
    const settingsWindow = createSettingsStores();
    const otherWindow = createSettingsStores();
    const seen = vi.fn();
    settingsWindow.sttServerSettings.subscribe(seen);

    otherWindow.sttServerSettings.set({ stt_base_url: "https://stt.test/v1" });
    for (const store of reloadSyncStores(settingsWindow)) store.reloadFromStorage();

    expect(broadcastSyncStores(otherWindow)).toContain(otherWindow.sttServerSettings);
    expect(settingsWindow.sttServerSettings.get().stt_base_url).toBe("https://stt.test/v1");
    expect(seen).toHaveBeenCalledTimes(1);
    localStorage.clear();
  });

  it("broadcasts each character's TTS parameters so another window's write reaches an open settings window", () => {
    localStorage.clear();
    const settingsWindow = createSettingsStores();
    const otherWindow = createSettingsStores();

    otherWindow.ttsParamsSettings.setParam("fish", "speed", 1.2);
    for (const store of reloadSyncStores(settingsWindow)) store.reloadFromStorage();

    expect(broadcastSyncStores(otherWindow)).toContain(otherWindow.ttsParamsSettings);
    expect(settingsWindow.ttsParamsSettings.get()).toEqual({ fish: { speed: 1.2 } });
    localStorage.clear();
  });

  it("keeps STT intent, the first-run hint and the login question window-local", () => {
    const stores = createSettingsStores();
    const reloadStores = reloadSyncStores(stores);
    const broadcastStores = broadcastSyncStores(stores);

    expect(reloadStores).not.toContain(stores.sttSettings);
    expect(reloadStores).not.toContain(stores.hintSettings);
    expect(reloadStores).not.toContain(stores.loginQuestionSettings);
    expect(broadcastStores).not.toContain(stores.sttSettings);
    expect(broadcastStores).not.toContain(stores.hintSettings);
    expect(broadcastStores).not.toContain(stores.loginQuestionSettings);
  });

  it("broadcasts noticing, its decision keys, health and speaking reasons, and keeps the ask flag local", () => {
    const stores = createSettingsStores();

    expect(broadcastSyncStores(stores)).toContain(stores.noticingSettings);
    expect(broadcastSyncStores(stores)).toContain(stores.noticingTimingSettings);
    expect(broadcastSyncStores(stores)).toContain(stores.decisionKeySettings);
    expect(broadcastSyncStores(stores)).toContain(stores.decisionHealthSettings);
    expect(broadcastSyncStores(stores)).toContain(stores.speakingReasonsSettings);
    expect(broadcastSyncStores(stores)).not.toContain(stores.noticingAskedSettings);
    expect(reloadSyncStores(stores)).not.toContain(stores.noticingAskedSettings);
  });

  it("binds speakingReasonsSettings to yui.speaking-reasons", () => {
    localStorage.clear();
    const store = createSettingsStores({ locale: "en" }).speakingReasonsSettings;
    store.updateReason("again", { label: "Next" });

    const stored = JSON.parse(localStorage.getItem("yui.speaking-reasons") ?? "null") as {
      entries?: { id: string; label: string }[];
    } | null;
    expect(stored?.entries?.find((r) => r.id === "again")?.label).toBe("Next");
    localStorage.clear();
  });

  it("returns stores with the required sync interfaces", () => {
    const stores = createSettingsStores();

    for (const store of reloadSyncStores(stores)) {
      expect(typeof store.reloadFromStorage).toBe("function");
    }
    for (const store of broadcastSyncStores(stores)) {
      expect(typeof store.reloadFromStorage).toBe("function");
      expect(typeof store.subscribe).toBe("function");
    }
  });
});
