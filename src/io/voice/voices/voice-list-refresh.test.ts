import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SpeakerOption } from "./speaker-selection";

const { listVoices, listFishVoices, selectFetch } = vi.hoisted(() => ({
  listVoices: vi.fn<typeof import("./tts-voices").listVoices>(async () => ({
    kind: "ok",
    ids: [],
  })),
  listFishVoices: vi.fn<typeof import("./fish-voices").listFishVoices>(async () => ({
    kind: "ok",
    voices: [],
  })),
  selectFetch: vi.fn(async () => undefined),
}));
vi.mock("./tts-voices", () => ({ listVoices, upsertVoice: vi.fn(), deleteVoice: vi.fn() }));
vi.mock("./fish-voices", () => ({
  listFishVoices,
  upsertFishVoice: vi.fn(),
  deleteFishVoice: vi.fn(),
}));
vi.mock("../../chat/stream/chat-client", () => ({ selectFetch }));

import { createVoiceListRefresh, wireVoiceListAutoRefresh } from "./voice-list-refresh";

const noopLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

/** Minimal stand-in for the speaker store — only the methods the refresher touches. */
function fakeStore(userOptions: SpeakerOption[] = []) {
  const setManifest = vi.fn();
  return {
    listUser: () => userOptions,
    setManifest,
    setOwner: vi.fn(),
    _manifest: () => setManifest.mock.calls.at(-1)?.[0],
  };
}

describe("createVoiceListRefresh", () => {
  beforeEach(() => {
    listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: [] });
    selectFetch.mockClear();
    noopLog.warn.mockClear();
  });

  it("does not call listVoices when tts_base_url is unset", async () => {
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({}),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(listVoices).not.toHaveBeenCalled();
    expect(store.setManifest).not.toHaveBeenCalled();
  });

  it.each([
    ["a listed", { kind: "ok", ids: ["ナツメ"] }, { kind: "ok" }, 1],
    ["a failed", { kind: "timeout" }, { kind: "timeout" }, 0],
  ] as const)("returns the outcome of %s list", async (_l, listed, outcome, manifests) => {
    listVoices.mockResolvedValue(listed as Awaited<ReturnType<typeof listVoices>>);
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: store,
      log: noopLog,
    });

    await expect(refresh()).resolves.toEqual(outcome);
    expect(store.setManifest).toHaveBeenCalledTimes(manifests);
  });

  it("maps the server ids into the manifest as id/label/empty ref_url", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["ナツメ", "あやせ"] });
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({
        tts_base_url: "http://localhost:8091",
        tts_speaker: "ナツメ",
      }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(listVoices).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "http://localhost:8091" }),
    );
    expect(store._manifest()).toEqual({
      available: [
        { id: "ナツメ", label: "ナツメ", ref_url: "" },
        { id: "あやせ", label: "あやせ", ref_url: "" },
      ],
      defaultValue: "ナツメ",
    });
  });

  it("hands listVoices the TTS key resolver so a gated server still answers", async () => {
    const getApiKey = vi.fn().mockResolvedValue("sk-tts");
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      getApiKey,
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(listVoices).toHaveBeenCalledWith(expect.objectContaining({ getApiKey }));
  });

  it("does not conjure a configured speaker the server does not list", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["あやせ"] });
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({
        tts_base_url: "http://localhost:8091",
        tts_speaker: "ナツメ",
      }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(store._manifest().defaultValue).toBe("");
  });

  it("excludes ids already owned by a user option so the richer user record stays authoritative", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["ナツメ", "myvoice"] });
    const store = fakeStore([
      {
        id: "myvoice",
        label: "My Voice",
        ref_url: "asset://x/clip.mp3",
        source: "user",
        provider: "irodori",
      },
    ]);
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(store._manifest().available).toEqual([{ id: "ナツメ", label: "ナツメ", ref_url: "" }]);
  });

  it("discards a stale (out-of-order) resolution instead of clobbering a newer manifest", async () => {
    let resolveSlow: (ids: string[]) => void = () => {};
    listVoices.mockReturnValueOnce(
      new Promise((res) => {
        resolveSlow = (ids) => res({ kind: "ok", ids });
      }),
    );
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: store,
      log: noopLog,
    });

    const first = refresh();
    listVoices.mockResolvedValueOnce({ kind: "ok", ids: ["fresh"] });
    await refresh();
    expect(store._manifest().available).toEqual([{ id: "fresh", label: "fresh", ref_url: "" }]);

    resolveSlow(["stale"]);
    await first;

    expect(store.setManifest).toHaveBeenCalledOnce();
    expect(store._manifest().available).toEqual([{ id: "fresh", label: "fresh", ref_url: "" }]);
  });

  it("warns instead of throwing when reading the endpoints config fails", async () => {
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => {
        throw new Error("config not loaded");
      },
      speakerSelection: store,
      log: noopLog,
    });

    await expect(refresh()).resolves.toEqual({ kind: "skipped" });
    expect(noopLog.warn).toHaveBeenCalledOnce();
    expect(store.setManifest).not.toHaveBeenCalled();
  });
});

describe("createVoiceListRefresh — openai", () => {
  it("lists the built-in voices without a request and re-uploads no local clip", async () => {
    listVoices.mockClear();
    const reuploadUserVoice = vi.fn();
    const store = fakeStore([
      {
        id: "myvoice",
        label: "My Voice",
        ref_url: "asset://x/clip.mp3",
        source: "user",
        provider: "irodori",
      },
    ]);
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "https://api.openai.com", tts_provider: "openai" }),
      speakerSelection: store,
      reuploadUserVoice,
      log: noopLog,
    });

    await refresh();

    expect(listVoices).not.toHaveBeenCalled();
    expect(store._manifest().available.map((o: SpeakerOption) => o.id)).toEqual([
      "alloy",
      "ash",
      "ballad",
      "coral",
      "echo",
      "fable",
      "nova",
      "onyx",
      "sage",
      "shimmer",
      "verse",
      "marin",
      "cedar",
    ]);
    expect(reuploadUserVoice).not.toHaveBeenCalled();
  });
});

describe("createVoiceListRefresh — provider-owned user voices", () => {
  const clip = (id: string, provider: "irodori" | "fish"): SpeakerOption => ({
    id,
    label: id,
    ref_url: `asset://x/${id}.wav`,
    source: "user",
    provider,
  });

  it("scopes the store to the live provider before the list request", async () => {
    let release: (ids: string[]) => void = () => {};
    listVoices.mockReturnValueOnce(
      new Promise((resolve) => {
        release = (ids) => resolve({ kind: "ok", ids });
      }),
    );
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://a" }),
      speakerSelection: store,
      log: noopLog,
    });

    const pending = refresh();
    await vi.waitFor(() => expect(listVoices).toHaveBeenCalled());
    expect(store.setOwner).toHaveBeenCalledWith("irodori", undefined);
    release([]);
    await pending;
  });

  it("re-uploads only the live provider's own lost clips", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: [] });
    const reuploadUserVoice = vi.fn().mockResolvedValue(undefined);
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://a", tts_provider: "irodori" }),
      speakerSelection: fakeStore([clip("mine", "irodori"), clip("fishvoice", "fish")]),
      reuploadUserVoice,
      log: noopLog,
    });

    await refresh();

    expect(reuploadUserVoice.mock.calls.map(([o]) => o.id)).toEqual(["mine"]);
  });

  it("never re-uploads under a provider whose upload names a new voice", async () => {
    listFishVoices.mockResolvedValue({ kind: "ok", voices: [] });
    const reuploadUserVoice = vi.fn().mockResolvedValue(undefined);
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "https://api.fish.audio", tts_provider: "fish" }),
      speakerSelection: fakeStore([clip("mine", "irodori"), clip("fishvoice", "fish")]),
      reuploadUserVoice,
      log: noopLog,
    });

    await refresh();

    expect(reuploadUserVoice).not.toHaveBeenCalled();
  });

  it("keeps a server voice listed when only another provider's user voice shares its id", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["shared"] });
    const store = fakeStore([clip("shared", "fish")]);
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://a", tts_provider: "irodori" }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(store._manifest().available.map((o: SpeakerOption) => o.id)).toEqual(["shared"]);
  });
});

describe("createVoiceListRefresh — provider switch", () => {
  it("clears the previous provider's voices when the new provider's list fails", async () => {
    let provider: "irodori" | "openai" = "openai";
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({
        tts_base_url: provider === "openai" ? "https://api.openai.com" : "http://a",
        tts_provider: provider,
      }),
      speakerSelection: store,
      log: noopLog,
    });
    await refresh();

    provider = "irodori";
    listVoices.mockResolvedValue({ kind: "unreachable" });
    await refresh();

    expect(store._manifest()).toEqual({ available: [], defaultValue: "" });
  });
});

describe("createVoiceListRefresh — re-uploading user voices the server lost", () => {
  beforeEach(() => {
    listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: [] });
    noopLog.warn.mockClear();
  });

  const userOpt: SpeakerOption = {
    id: "myvoice",
    label: "My Voice",
    ref_url: "asset://x/clip.mp3",
    source: "user",
    provider: "irodori",
  };

  it("a failed list (null) leaves the manifest untouched and re-uploads nothing", async () => {
    listVoices.mockResolvedValue({ kind: "unreachable" });
    const reuploadUserVoice = vi.fn();
    const store = fakeStore([userOpt]);
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: store,
      reuploadUserVoice,
      log: noopLog,
    });

    await refresh();

    expect(store.setManifest).not.toHaveBeenCalled();
    expect(reuploadUserVoice).not.toHaveBeenCalled();
    expect(noopLog.warn).not.toHaveBeenCalledWith("voice_list_refresh_failed", expect.anything());
  });

  it("a successful empty list keeps today's behaviour: empty manifest + re-upload of the lost clip", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: [] });
    const reuploadUserVoice = vi.fn().mockResolvedValue(undefined);
    const store = fakeStore([userOpt]);
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: store,
      reuploadUserVoice,
      log: noopLog,
    });

    await refresh();

    expect(store._manifest()).toEqual({ available: [], defaultValue: "" });
    expect(reuploadUserVoice).toHaveBeenCalledWith(userOpt);
  });

  it("re-uploads a user option missing from the server list", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["ナツメ"] });
    const reuploadUserVoice = vi.fn().mockResolvedValue(undefined);
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: fakeStore([userOpt]),
      reuploadUserVoice,
      log: noopLog,
    });

    await refresh();

    expect(reuploadUserVoice).toHaveBeenCalledWith(userOpt);
  });

  it("leaves a user option alone when the server still lists it", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["myvoice"] });
    const reuploadUserVoice = vi.fn();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: fakeStore([userOpt]),
      reuploadUserVoice,
      log: noopLog,
    });

    await refresh();

    expect(reuploadUserVoice).not.toHaveBeenCalled();
  });

  it("skips a user option with no local clip to re-upload from", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: [] });
    const reuploadUserVoice = vi.fn();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: fakeStore([{ ...userOpt, ref_url: "" }]),
      reuploadUserVoice,
      log: noopLog,
    });

    await refresh();

    expect(reuploadUserVoice).not.toHaveBeenCalled();
  });

  it("warns and still completes when a re-upload rejects", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: [] });
    const reuploadUserVoice = vi.fn().mockRejectedValue(new Error("server sad"));
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: fakeStore([userOpt]),
      reuploadUserVoice,
      log: noopLog,
    });

    await expect(refresh()).resolves.toEqual({ kind: "ok" });
    expect(noopLog.warn).toHaveBeenCalledWith(
      "voice_reupload_failed",
      expect.objectContaining({ id: "myvoice" }),
    );
  });
});

describe("createVoiceListRefresh — fish", () => {
  it("maps the model list's _id/title entries into the manifest", async () => {
    listFishVoices.mockResolvedValue({
      kind: "ok",
      voices: [
        { id: "m1", label: "ナツメ" },
        { id: "m2", label: "ムラサメ" },
      ],
    });
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "https://api.fish.audio", tts_provider: "fish" }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(listFishVoices).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "https://api.fish.audio" }),
    );
    expect(store._manifest().available).toEqual([
      { id: "m1", label: "ナツメ", ref_url: "" },
      { id: "m2", label: "ムラサメ", ref_url: "" },
    ]);
  });

  it("offers no manifest while the provider has no voice API", async () => {
    listFishVoices.mockClear();
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "https://x", tts_provider: "not-a-provider" as never }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(store.setManifest).not.toHaveBeenCalled();
  });
});

describe("wireVoiceListAutoRefresh — endpoints override edits refetch the voice list", () => {
  function fakeSettings(initial: {
    tts_base_url?: string;
    tts_speaker?: string;
    tts_provider?: "irodori" | "openai";
  }) {
    let value = initial;
    const subs = new Set<() => void>();
    return {
      subscribe: (cb: () => void) => {
        subs.add(cb);
        return () => subs.delete(cb);
      },
      set(next: typeof initial) {
        value = next;
        for (const cb of subs) cb();
      },
      get: () => value,
    };
  }

  it("refreshes when tts_base_url changes", () => {
    const settings = fakeSettings({ tts_base_url: "http://a" });
    const refresh = vi.fn().mockResolvedValue(undefined);
    wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      getEndpoints: settings.get,
      refresh,
    });

    settings.set({ tts_base_url: "http://b" });

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("refreshes when tts_speaker changes", () => {
    const settings = fakeSettings({ tts_base_url: "http://a", tts_speaker: "x" });
    const refresh = vi.fn().mockResolvedValue(undefined);
    wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      getEndpoints: settings.get,
      refresh,
    });

    settings.set({ tts_base_url: "http://a", tts_speaker: "y" });

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("refreshes on each provider switch while the URL stays the same", () => {
    const settings = fakeSettings({ tts_base_url: "http://a", tts_provider: "irodori" });
    const refresh = vi.fn().mockResolvedValue(undefined);
    wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      getEndpoints: settings.get,
      refresh,
    });

    settings.set({ tts_base_url: "http://a", tts_provider: "openai" });
    settings.set({ tts_base_url: "http://a", tts_provider: "irodori" });

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("refreshes once per TTS key change", () => {
    const settings = fakeSettings({ tts_base_url: "http://a" });
    let notifyKey: () => void = () => {};
    const refresh = vi.fn().mockResolvedValue(undefined);
    wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      subscribeKey: (cb) => {
        notifyKey = cb;
        return () => {};
      },
      getEndpoints: settings.get,
      refresh,
    });

    notifyKey();

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("ignores a commit that leaves the TTS fields unchanged", () => {
    const settings = fakeSettings({ tts_base_url: "http://a" });
    const refresh = vi.fn();
    wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      getEndpoints: settings.get,
      refresh,
    });

    settings.set({ tts_base_url: "http://a" }); // e.g. a chat-field edit notified the store

    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not throw when getEndpoints throws at wire time (pet window wires before config loads)", () => {
    const settings = fakeSettings({ tts_base_url: "http://a" });
    const refresh = vi.fn().mockResolvedValue(undefined);

    expect(() =>
      wireVoiceListAutoRefresh({
        subscribe: settings.subscribe,
        getEndpoints: () => {
          throw new Error("[config] store.get() before load()");
        },
        refresh,
      }),
    ).not.toThrow();
  });

  it("recovers after a wire-time getEndpoints throw: the first readable change refreshes", () => {
    const settings = fakeSettings({ tts_base_url: "http://a" });
    const refresh = vi.fn().mockResolvedValue(undefined);
    let loaded = false;
    wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      getEndpoints: () => {
        if (!loaded) throw new Error("[config] store.get() before load()");
        return settings.get();
      },
      refresh,
    });

    loaded = true;
    settings.set({ tts_base_url: "http://b" });

    expect(refresh).toHaveBeenCalledOnce();
  });

  it("skips a commit while getEndpoints still throws, without breaking the subscriber", () => {
    const settings = fakeSettings({ tts_base_url: "http://a" });
    const refresh = vi.fn().mockResolvedValue(undefined);
    wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      getEndpoints: () => {
        throw new Error("[config] store.get() before load()");
      },
      refresh,
    });

    expect(() => settings.set({ tts_base_url: "http://b" })).not.toThrow();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("returns the store's unsubscribe", () => {
    const settings = fakeSettings({});
    const refresh = vi.fn();
    const off = wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      getEndpoints: settings.get,
      refresh,
    });

    off();
    settings.set({ tts_base_url: "http://b" });

    expect(refresh).not.toHaveBeenCalled();
  });
});
