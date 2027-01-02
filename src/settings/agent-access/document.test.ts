/**
 * document.test.ts — the settings document an agent reads and patches.
 *
 * Pins the exposed path set, a direct write, validation, the filler phrase limits, the allow
 * rows that wait for the user, and the merge of a partial nested patch.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { createSettingsStores } from "../settings-stores";
import { createFillerSettings, type FillerSettings } from "../voice/filler-settings";
import { applyPatch, readDocument, writeRow } from "./document";
import { ROWS } from "./rows";

const EXPOSED_PATHS = [
  "appearance.text_size",
  "appearance.theme",
  "body.climb",
  "body.fall",
  "body.gaze",
  "body.mouth_gain",
  "bubble.display",
  "character.active_hours",
  "character.reasoning_effort",
  "character.speaking_reasons",
  "limits.addressed_chain_max",
  "limits.proactive_gap_ms",
  "limits.tier2_max",
  "limits.urgent_max",
  "pace.base",
  "pace.rest",
  "performance.idle_throttle",
  "privacy.excluded_apps",
  "privacy.external_signals",
  "privacy.noticing.away_ms",
  "privacy.noticing.break_wait_ms",
  "privacy.noticing.enabled",
  "privacy.noticing.paused",
  "privacy.noticing.picture_interval_ms",
  "privacy.noticing.response_timeout_ms",
  "privacy.noticing.send_conversation",
  "privacy.noticing.settle_ms",
  "privacy.screen_display",
  "privacy.screen_requests",
  "privacy.screen_watch.enabled",
  "privacy.screen_watch.long_session_ms",
  "privacy.screen_watch.prev_dwell_ms",
  "privacy.screen_watch.settle_ms",
  "privacy.screenshot",
  "privacy.thread_turns",
  "relations.enabled",
  "threads.reaction_count",
  "threads.reaction_wait_min",
  "threads.reactions",
  "unified_chat",
  "user.name",
  "voice.filler.enabled",
  "voice.filler.language",
  "voice.filler.phrases.ask_allow",
  "voice.filler.phrases.ask_allow_interject",
  "voice.filler.phrases.ask_choose",
  "voice.filler.phrases.ask_choose_interject",
  "voice.filler.phrases.first",
  "voice.filler.phrases.long_wait",
  "voice.filler.phrases.quit_confirm",
  "voice.filler.phrases.repeat",
  "voice.filler.phrases.resume",
  "voice.filler.phrases.sleep_talk",
  "voice.filler.phrases.threads_open",
  "voice.filler.phrases.threads_raise",
  "voice.filler.phrases.timeout",
  "voice.filler.phrases.unreachable",
  "voice.filler.phrases.wake_deep",
  "voice.filler.phrases.wake_light",
  "voice.one_at_a_time",
  "voice.output",
  "voice.readings",
  "voice_input.barge_in",
  "voice_input.silence_ms",
];

function leafPaths(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    leafPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("readDocument", () => {
  it("holds exactly the exposed paths", () => {
    const paths = leafPaths(readDocument(createSettingsStores())).sort();

    expect(paths).toEqual(EXPOSED_PATHS);
    expect(paths).not.toContain("endpoints.chat");
    expect(paths).not.toContain("card");
    expect(paths).not.toContain("presence");
    expect(paths).not.toContain("proactive");
  });
});

describe("applyPatch", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes a direct setting and answers ok", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, { bubble: { display: "keep" } });

    expect(result.direct).toEqual({ "bubble.display": "ok" });
    expect(result.allow).toEqual([]);
    expect(stores.bubbleDisplaySettings.get()).toEqual({ mode: "keep" });
  });

  it("rejects a bubble display mode outside the list and leaves the store", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, { bubble: { display: "always" } });

    expect(result.direct).toEqual({ "bubble.display": "error: invalid bubble.display" });
    expect(stores.bubbleDisplaySettings.get()).toEqual({ mode: "recede" });
  });

  it("rejects a theme outside the list and leaves the store", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, { appearance: { theme: "neon" } });

    expect(result.direct).toEqual({ "appearance.theme": "error: invalid appearance.theme" });
    expect(stores.themeSettings.get()).toEqual({ theme: "system" });
  });

  it("rejects a number a store would clamp", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, { voice_input: { silence_ms: 100 } });

    expect(result.direct).toEqual({
      "voice_input.silence_ms": "error: invalid voice_input.silence_ms",
    });
    expect(stores.vadSettings.get().silenceMs).toBe(1500);
  });

  it("answers an unknown path with an error", async () => {
    const result = await applyPatch(createSettingsStores(), {
      endpoints: { chat: "https://example" },
    });

    expect(result.direct).toEqual({ "endpoints.chat": "error: unknown endpoints.chat" });
  });

  it("returns an allow setting without writing it", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, { privacy: { screenshot: true } });

    expect(result.allow).toEqual([
      { path: "privacy.screenshot", labelKey: "screenshot.label", from: false, to: true },
    ]);
    expect(result.direct).toEqual({});
    expect(stores.screenshotSettings.get().enabled).toBe(false);
  });

  it("clears the active hours when their value is null", async () => {
    const stores = createSettingsStores();
    stores.activeHoursSettings.setSpans([{ start: "09:00", end: "17:00", pace: "high" }]);

    const result = await applyPatch(stores, { character: { active_hours: null } });

    expect(result.direct).toEqual({ "character.active_hours": "ok" });
    expect(stores.activeHoursSettings.get()).toEqual({ spans: null });
  });

  it("keeps the sibling field on a nested patch", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, {
      privacy: { screen_watch: { settle_ms: 30_000 } },
    });

    expect(result.direct).toEqual({});
    expect(result.allow).toEqual([
      {
        path: "privacy.screen_watch.settle_ms",
        labelKey: "screen.settle_label",
        from: 0,
        to: 30_000,
      },
    ]);
    expect(stores.screenSettings.get()).toEqual({ enabled: false });
  });

  it("answers an unchanged document as a no-op", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, readDocument(stores));

    expect(result.direct).toEqual(Object.fromEntries(EXPOSED_PATHS.map((path) => [path, "ok"])));
    expect(result.allow).toEqual([]);
  });

  it.each([
    "privacy.screenshot",
    "bubble.display",
  ])("answers a dotted key %s as unknown", async (key) => {
    const stores = createSettingsStores();
    const before = readDocument(stores);

    const result = await applyPatch(stores, { [key]: true });

    expect(result.direct).toEqual({ [key]: `error: unknown ${key}` });
    expect(readDocument(stores)).toEqual(before);
  });

  it.each([-1, 1.5, "1", null])("rejects the screen display %j", async (display) => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, { privacy: { screen_display: display } });

    expect(result.direct).toEqual({
      "privacy.screen_display": "error: invalid privacy.screen_display",
    });
  });

  it("asks to switch a window source to a display, and reads that source as no display", async () => {
    const stores = createSettingsStores();
    stores.screenshotSettings.setSource({ kind: "front_window" });

    expect(readDocument(stores)).toMatchObject({ privacy: { screen_display: null } });
    const result = await applyPatch(stores, { privacy: { screen_display: 1 } });

    expect(result.allow).toEqual([
      { path: "privacy.screen_display", labelKey: "screenshot.source_label", from: null, to: 1 },
    ]);
    expect((await applyPatch(stores, { privacy: { screen_display: null } })).direct).toEqual({
      "privacy.screen_display": "ok",
    });
  });

  it("returns one result per changed path in a mixed patch", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, {
      bubble: { display: "voice_only" },
      appearance: { theme: "neon" },
      endpoints: { chat: "https://example" },
      privacy: { screenshot: true, screen_display: -1 },
    });

    expect(result.direct).toEqual({
      "bubble.display": "ok",
      "appearance.theme": "error: invalid appearance.theme",
      "endpoints.chat": "error: unknown endpoints.chat",
      "privacy.screen_display": "error: invalid privacy.screen_display",
    });
    expect(result.allow).toEqual([
      { path: "privacy.screenshot", labelKey: "screenshot.label", from: false, to: true },
    ]);
    expect(stores.bubbleDisplaySettings.get().mode).toBe("voice_only");
    expect(stores.themeSettings.get().theme).toBe("system");
    expect(stores.screenshotSettings.get().enabled).toBe(false);
  });

  it("exposes the noticing switches as allow rows and leaves the decision model connection out", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, {
      privacy: {
        noticing: {
          paused: true,
          send_conversation: true,
          provider: "alibaba",
          address: "https://example.maas.aliyuncs.com",
          key: "key",
          accepted: true,
        },
        excluded_apps: ["Slack"],
      },
    });

    expect(result.allow).toEqual([
      { path: "privacy.noticing.paused", labelKey: "noticing.paused_label", from: false, to: true },
      {
        path: "privacy.noticing.send_conversation",
        labelKey: "noticing.talk_label",
        from: false,
        to: true,
      },
      { path: "privacy.excluded_apps", labelKey: "excluded_apps.label", from: [], to: ["Slack"] },
    ]);
    expect(result.direct).toEqual({
      "privacy.noticing.provider": "error: unknown privacy.noticing.provider",
      "privacy.noticing.address": "error: unknown privacy.noticing.address",
      "privacy.noticing.key": "error: unknown privacy.noticing.key",
      "privacy.noticing.accepted": "error: unknown privacy.noticing.accepted",
    });
  });

  it("refuses to enable noticing until a key is accepted, then asks for Allow", async () => {
    const stores = createSettingsStores();

    expect(await applyPatch(stores, { privacy: { noticing: { enabled: true } } })).toEqual({
      direct: { "privacy.noticing.enabled": "error: invalid privacy.noticing.enabled" },
      allow: [],
    });

    stores.noticingSettings.setAccepted("google", true);
    expect(await applyPatch(stores, { privacy: { noticing: { enabled: true } } })).toEqual({
      direct: {},
      allow: [
        { path: "privacy.noticing.enabled", labelKey: "noticing.label", from: false, to: true },
      ],
    });
    await writeRow(ROWS.find((r) => r.path === "privacy.noticing.enabled")!, stores, true);
    expect(stores.noticingSettings.get().enabled).toBe(true);
  });

  it("asks to change the excluded apps list and writes a valid one through its row", async () => {
    const stores = createSettingsStores();
    const listed: string[] = ["Slack", "Blender"];

    expect(await applyPatch(stores, { privacy: { excluded_apps: listed } })).toEqual({
      direct: {},
      allow: [
        { path: "privacy.excluded_apps", labelKey: "excluded_apps.label", from: [], to: listed },
      ],
    });
    expect(await applyPatch(stores, { privacy: { excluded_apps: [" Slack "] } })).toEqual({
      direct: { "privacy.excluded_apps": "error: invalid privacy.excluded_apps" },
      allow: [],
    });
    await writeRow(ROWS.find((r) => r.path === "privacy.excluded_apps")!, stores, listed);
    expect(stores.excludedAppsSettings.get()).toEqual(listed);
  });

  it("reads voice.output false in a held Focus, and writing true releases the hold", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 26, 21, 10).getTime());
    const stores = createSettingsStores();
    stores.restSettings.start("focus_25");
    stores.restSettings.setVoiceOff(true);

    const held = (readDocument(stores).voice as { output: boolean }).output;
    const result = await applyPatch(stores, { voice: { output: true } });

    expect([held, result.direct, stores.restSettings.get()?.voiceOff]).toEqual([
      false,
      { "voice.output": "ok" },
      undefined,
    ]);
  });

  it("keeps voice.output false after the Focus when the agent turns it off during a held Focus", async () => {
    const T0 = new Date(2026, 10, 26, 21, 10).getTime();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const stores = createSettingsStores();
    stores.restSettings.start("focus_25");
    stores.restSettings.setVoiceOff(true);

    const result = await applyPatch(stores, { voice: { output: false } });
    const held = (readDocument(stores).voice as { output: boolean }).output;
    vi.setSystemTime(T0 + 25 * 60_000);
    const after = (readDocument(stores).voice as { output: boolean }).output;

    expect([result.direct, held, after]).toEqual([{ "voice.output": "ok" }, false, false]);
  });

  it("answers an empty object at a leaf as invalid", async () => {
    const stores = createSettingsStores();

    const result = await applyPatch(stores, { bubble: { display: {} } });

    expect(result.direct).toEqual({ "bubble.display": "error: invalid bubble.display" });
    expect(stores.bubbleDisplaySettings.get()).toEqual({ mode: "recede" });
  });
});

describe("voice.filler.phrases", () => {
  const phrasesOf = (stores: ReturnType<typeof createSettingsStores>) =>
    (readDocument(stores).voice as { filler: { phrases: Record<string, unknown> } }).filler.phrases;

  it("reads and writes one tier of the current language, and [] clears it", async () => {
    const stores = createSettingsStores();
    stores.fillerSettings.setLanguage("en");
    stores.fillerSettings.setCustomPool("en", { first: ["Hmm."], repeat: ["Wait."] });
    stores.fillerSettings.setCustomPool("ja", { first: ["うーん…"] });

    expect(phrasesOf(stores)).toMatchObject({
      first: ["Hmm."],
      repeat: ["Wait."],
      timeout: [],
    });

    const result = await applyPatch(stores, {
      voice: { filler: { phrases: { first: ["One sec.", "Let me see."] } } },
    });

    expect(result.direct).toEqual({ "voice.filler.phrases.first": "ok" });
    expect(stores.fillerSettings.get().customPools).toEqual({
      en: { first: ["One sec.", "Let me see."], repeat: ["Wait."] },
      ja: { first: ["うーん…"] },
    });

    const cleared = await applyPatch(stores, { voice: { filler: { phrases: { first: [] } } } });

    expect(cleared.direct).toEqual({ "voice.filler.phrases.first": "ok" });
    expect(phrasesOf(stores).first).toEqual([]);
  });

  it("keeps a phrase another store on the same storage just wrote in the same language", async () => {
    let stored: FillerSettings | null = null;
    const storage = {
      get data(): FillerSettings | null {
        return stored;
      },
      load: () => stored,
      save: (s: FillerSettings) => {
        stored = s;
      },
    };
    const stores = {
      ...createSettingsStores(),
      fillerSettings: createFillerSettings({ storage }),
    };
    const other = createFillerSettings({ storage });
    other.setCustomPool("ja", { repeat: ["Wait."] });

    const result = await applyPatch(stores, {
      voice: { filler: { phrases: { first: ["Hmm."] } } },
    });

    expect(result.direct).toEqual({ "voice.filler.phrases.first": "ok" });
    expect(storage.data?.customPools.ja).toEqual({ first: ["Hmm."], repeat: ["Wait."] });
  });

  it("rejects a list outside the limits, and takes 80 characters and 10 items", async () => {
    const stores = createSettingsStores();
    const write = (value: unknown) =>
      applyPatch(stores, { voice: { filler: { phrases: { first: value } } } });

    for (const value of [
      [1],
      [" Hmm."],
      [""],
      ["a\nb"],
      ["x".repeat(81)],
      Array(11).fill("x"),
      "Hmm.",
      null,
    ]) {
      const result = await write(value);

      expect(result.direct).toEqual({
        "voice.filler.phrases.first": "error: invalid voice.filler.phrases.first",
      });
      expect(stores.fillerSettings.get().customPools).toEqual({});
    }

    expect((await write(["x".repeat(80)])).direct).toEqual({
      "voice.filler.phrases.first": "ok",
    });
    expect((await write(Array(10).fill("y"))).direct).toEqual({
      "voice.filler.phrases.first": "ok",
    });
  });
});

describe("pace.rest", () => {
  const row = ROWS.find((r) => r.path === "pace.rest")!;
  const restOf = (stores: ReturnType<typeof createSettingsStores>) =>
    (readDocument(stores).pace as { rest: unknown }).rest;
  const T0 = new Date(2026, 10, 26, 21, 10).getTime();

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    "hour",
    "tonight",
    "morning",
    "until_off",
    "focus_25",
    "focus_50",
  ])("asks to start %s, and the allowed write reads it back", async (choice) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const stores = createSettingsStores();

    const result = await applyPatch(stores, { pace: { rest: choice } });
    const written = await writeRow(row, stores, choice);

    expect(result).toEqual({
      direct: {},
      allow: [{ path: "pace.rest", labelKey: "character_menu.rest", from: "off", to: choice }],
    });
    expect([written, restOf(stores)]).toEqual(["ok", choice]);
  });

  it("asks to end a running Rest with off, and the allowed write reads off", async () => {
    const stores = createSettingsStores();
    await writeRow(row, stores, "hour");

    const result = await applyPatch(stores, { pace: { rest: "off" } });
    await writeRow(row, stores, "off");

    expect(result.allow).toEqual([
      { path: "pace.rest", labelKey: "character_menu.rest", from: "hour", to: "off" },
    ]);
    expect(restOf(stores)).toBe("off");
  });

  it("rejects a value outside the Rest choices", async () => {
    const result = await applyPatch(createSettingsStores(), { pace: { rest: true } });

    expect(result.direct).toEqual({ "pace.rest": "error: invalid pace.rest" });
  });

  it("answers the value it already reads with ok, asking nothing and keeping the running end", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const stores = createSettingsStores();
    const off = await applyPatch(stores, { pace: { rest: "off" } });
    await writeRow(row, stores, "hour");
    vi.setSystemTime(T0 + 600_000);

    const same = await applyPatch(stores, { pace: { rest: "hour" } });
    vi.setSystemTime(T0 + 3_600_000);

    expect([off, same]).toEqual([
      { direct: { "pace.rest": "ok" }, allow: [] },
      { direct: { "pace.rest": "ok" }, allow: [] },
    ]);
    expect(restOf(stores)).toBe("off");
  });

  it("takes tonight before midnight and refuses it after, as the menu offers it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 26, 23, 30).getTime());
    const evening = await applyPatch(createSettingsStores(), { pace: { rest: "tonight" } });
    vi.setSystemTime(new Date(2026, 10, 27, 0, 30).getTime());
    const night = await applyPatch(createSettingsStores(), { pace: { rest: "tonight" } });

    expect([evening.allow.map((c) => c.to), night.direct]).toEqual([
      ["tonight"],
      { "pace.rest": "error: invalid pace.rest" },
    ]);
  });

  it("reads off once the Rest has ended", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const stores = createSettingsStores();
    await writeRow(row, stores, "focus_25");

    vi.setSystemTime(T0 + 1_500_000);

    expect(restOf(stores)).toBe("off");
  });
});
