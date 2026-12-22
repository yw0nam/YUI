import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceSchema } from "../../../contract";
import { TTS_ADAPTERS } from "../tts-providers/tts-adapters";
import { createSpeakerSelection, type SpeakerOption } from "./speaker-selection";
import { createVoiceListRefresh, wireVoiceListAutoRefresh } from "./voice-list-refresh";
import { createVoiceSchemaStore, readServerVoiceSchema } from "./voice-schema-store";

const noopLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const fetchVoices = vi.fn<typeof fetch>();
const voiceList = (...ids: string[]) => Response.json({ data: ids.map((id) => ({ id })) });

beforeEach(() => {
  fetchVoices.mockReset().mockImplementation(async () => voiceList());
  vi.stubGlobal("fetch", fetchVoices);
  noopLog.warn.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

/** Minimal stand-in for the speaker store — only the methods the refresher touches. */
function fakeStore(userOptions: SpeakerOption[] = []) {
  const setManifest = vi.fn();
  return {
    listUser: () => userOptions,
    reloadFromStorage: vi.fn(),
    setManifest,
    setOwner: vi.fn(),
    _manifest: () => setManifest.mock.calls.at(-1)?.[0],
  };
}

describe("createVoiceListRefresh", () => {
  it("uses the endpoint pick across models and falls back to the first available speaker", async () => {
    let url = "http://local:5000";
    let model = "A";
    let picks: Record<string, string> = {};
    const store = createSpeakerSelection({
      defaultValue: "",
      storage: { load: () => null, save: vi.fn() },
      endpointStorage: {
        load: () => picks,
        save: (value) => {
          picks = value;
        },
      },
    });
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({
        tts_provider: "style-bert-vits2",
        tts_base_url: url,
        tts_model: model,
      }),
      speakerSelection: store,
      log: noopLog,
    });
    fetchVoices.mockImplementation(async () =>
      Response.json({
        "0": { config_path: "A/config.json", spk2id: { Mina: 0, Kai: 1 } },
        "1": { config_path: "B/config.json", spk2id: { Nao: 0, Kai: 1 } },
        "2": { config_path: "C/config.json", spk2id: { Rei: 0, Mio: 1 } },
      }),
    );
    await refresh();
    store.pin("Kai");
    model = "B";
    const pending = refresh();
    expect(store.getActiveId()).toBe("");
    await pending;
    expect(store.getActiveId()).toBe("Kai");
    model = "C";
    await refresh();
    expect(store.getActiveId()).toBe("Rei");
    model = "A";
    url = "http://other:5000";
    await refresh();
    expect(store.getActiveId()).toBe("Mina");
    url = "http://local:5000/";
    await refresh();
    expect(store.getActiveId()).toBe("Kai");
  });

  it("keeps a Base clip through a failed list and hides it when its server confirms deletion", async () => {
    const baseUrl = "http://localhost:8091";
    const store = createSpeakerSelection({ defaultValue: "" });
    store.setOwner({ provider: "qwen3-tts", endpoint: baseUrl });
    store.addUserOption({ id: "reader", ref_url: "asset://localhost/clip.wav" });
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_provider: "qwen3-tts", tts_base_url: baseUrl }),
      speakerSelection: store,
      log: noopLog,
    });
    fetchVoices
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json({ uploaded_voices: [] }));
    await expect(refresh()).resolves.toEqual({ kind: "unreachable" });
    expect(store.getActiveId()).toBe("reader");
    await expect(refresh()).resolves.toEqual({ kind: "ok" });
    expect(store.list()).toEqual([]);
    expect(store.listUser().map((v) => v.ref_url)).toEqual(["asset://localhost/clip.wav"]);
  });

  it("does not request voices when tts_base_url is unset", async () => {
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({}),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(fetchVoices).not.toHaveBeenCalled();
    expect(store.setManifest).not.toHaveBeenCalled();
  });

  it.each([
    ["a successful", voiceList("ナツメ"), { kind: "ok" }, 1],
    ["a failed", new Response(null, { status: 503 }), { kind: "http", status: 503 }, 0],
  ] as const)("returns the outcome of %s list", async (_l, listed, outcome, manifests) => {
    fetchVoices.mockResolvedValue(listed);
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
    fetchVoices.mockResolvedValue(voiceList("ナツメ", "あやせ"));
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

    expect(fetchVoices).toHaveBeenCalledWith(
      "http://localhost:8091/v1/audio/voices",
      expect.anything(),
    );
    expect(store._manifest()).toEqual({
      available: [
        { id: "ナツメ", label: "ナツメ", ref_url: "" },
        { id: "あやせ", label: "あやせ", ref_url: "" },
      ],
      defaultValue: "ナツメ",
    });
  });

  it("sends the configured TTS key in the voice list request", async () => {
    const getApiKey = vi.fn().mockResolvedValue("sk-tts");
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      getApiKey,
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(fetchVoices).toHaveBeenCalledWith(
      "http://localhost:8091/v1/audio/voices",
      expect.objectContaining({ headers: { Authorization: "Bearer sk-tts" } }),
    );
  });

  it("does not conjure a configured speaker the server does not list", async () => {
    fetchVoices.mockResolvedValue(voiceList("あやせ"));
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
    fetchVoices.mockResolvedValue(voiceList("ナツメ", "myvoice"));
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
    fetchVoices.mockReturnValueOnce(
      new Promise((res) => {
        resolveSlow = (ids) => res(voiceList(...ids));
      }),
    );
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      speakerSelection: store,
      log: noopLog,
    });

    const first = refresh();
    fetchVoices.mockResolvedValueOnce(voiceList("fresh"));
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

describe("createVoiceListRefresh — voice schema", () => {
  const styleSchema = (...styles: string[]): VoiceSchema => ({
    type: "object",
    properties: {
      style: {
        type: "string",
        enum: styles,
        description:
          "Voice style supported by the active Style-Bert-VITS2 model; never put the words to speak here",
      },
    },
    required: ["style"],
    additionalProperties: false,
  });
  const sbv2Models = (model: string, styles?: Record<string, number>) =>
    Response.json({
      "0": {
        config_path: `voices/${model}/config.json`,
        spk2id: { Rei: 0 },
        ...(styles === undefined ? {} : { style2id: styles }),
      },
    });
  const endpointsFor =
    (model: string, baseUrl = "http://tts.test") =>
    () => ({
      tts_provider: "style-bert-vits2" as const,
      tts_base_url: baseUrl,
      tts_model: model,
    });

  it("publishes the fetched voice schema under the live scope", async () => {
    const store = createVoiceSchemaStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: endpointsFor("", "http://tts.test/"),
      speakerSelection: fakeStore(),
      voiceSchemaStore: store,
      log: noopLog,
    });
    fetchVoices.mockResolvedValue(sbv2Models("jvnv-F1-jp", { Neutral: 0, Happy: 1 }));

    await refresh();

    expect(store.get("style-bert-vits2\nhttp://tts.test\njvnv-F1-jp")).toEqual(
      styleSchema("Happy", "Neutral"),
    );
  });

  it("keeps two windows' voice schema stores from leaking into each other", async () => {
    const one = createVoiceSchemaStore();
    const two = createVoiceSchemaStore();
    const scope = "style-bert-vits2\nhttp://tts.test\nVoiceModel";
    const first = createVoiceListRefresh({
      getEndpoints: endpointsFor("VoiceModel"),
      speakerSelection: fakeStore(),
      voiceSchemaStore: one,
      log: noopLog,
    });
    const second = createVoiceListRefresh({
      getEndpoints: endpointsFor("VoiceModel"),
      speakerSelection: fakeStore(),
      voiceSchemaStore: two,
      log: noopLog,
    });
    fetchVoices.mockResolvedValueOnce(sbv2Models("VoiceModel", { Happy: 0 }));

    await first();
    expect(one.get(scope)).toEqual(styleSchema("Happy"));
    expect(two.get(scope)).toBeNull();

    fetchVoices.mockResolvedValueOnce(sbv2Models("VoiceModel", { Sad: 0 }));
    await second();
    expect(one.get(scope)).toEqual(styleSchema("Happy"));
    expect(two.get(scope)).toEqual(styleSchema("Sad"));
  });

  it("clears the schema when the scope changes", async () => {
    const store = createVoiceSchemaStore();
    let model = "First";
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({
        tts_provider: "style-bert-vits2" as const,
        tts_base_url: "http://tts.test",
        tts_model: model,
      }),
      speakerSelection: fakeStore(),
      voiceSchemaStore: store,
      log: noopLog,
    });
    fetchVoices.mockResolvedValueOnce(sbv2Models("First", { Happy: 0 }));
    await refresh();
    expect(store.get("style-bert-vits2\nhttp://tts.test\nFirst")).toEqual(styleSchema("Happy"));

    model = "Second";
    fetchVoices.mockRejectedValueOnce(new Error("offline"));
    await expect(refresh()).resolves.toEqual({ kind: "unreachable" });

    expect(store.get("style-bert-vits2\nhttp://tts.test\nFirst")).toBeNull();
  });

  it("drops a stale generation's voice schema instead of overwriting the newer one", async () => {
    let resolveSlow: (response: Response) => void = () => {};
    fetchVoices.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSlow = resolve;
      }),
    );
    const store = createVoiceSchemaStore();
    const scope = "style-bert-vits2\nhttp://tts.test\nVoiceModel";
    const refresh = createVoiceListRefresh({
      getEndpoints: endpointsFor("VoiceModel"),
      speakerSelection: fakeStore(),
      voiceSchemaStore: store,
      log: noopLog,
    });

    const first = refresh();
    fetchVoices.mockResolvedValueOnce(sbv2Models("VoiceModel", { Sad: 0 }));
    await refresh();
    expect(store.get(scope)).toEqual(styleSchema("Sad"));

    resolveSlow(sbv2Models("VoiceModel", { Happy: 0 }));
    await first;

    expect(store.get(scope)).toEqual(styleSchema("Sad"));
  });

  it("does not notify subscribers when a refresh returns the same schema", async () => {
    const store = createVoiceSchemaStore();
    const scope = "style-bert-vits2\nhttp://tts.test\nVoiceModel";
    const refresh = createVoiceListRefresh({
      getEndpoints: endpointsFor("VoiceModel"),
      speakerSelection: fakeStore(),
      voiceSchemaStore: store,
      log: noopLog,
    });
    fetchVoices
      .mockResolvedValueOnce(sbv2Models("VoiceModel", { Neutral: 0, Happy: 1 }))
      .mockResolvedValueOnce(sbv2Models("VoiceModel", { Happy: 0, Neutral: 2 }));
    const heard = vi.fn();
    store.subscribe(heard);

    await refresh();
    expect(store.get(scope)).toEqual(styleSchema("Happy", "Neutral"));
    expect(heard).toHaveBeenCalledTimes(1);
    await refresh();

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("keeps the last schema when a refresh fails", async () => {
    const store = createVoiceSchemaStore();
    const scope = "style-bert-vits2\nhttp://tts.test\nVoiceModel";
    const refresh = createVoiceListRefresh({
      getEndpoints: endpointsFor("VoiceModel"),
      speakerSelection: fakeStore(),
      voiceSchemaStore: store,
      log: noopLog,
    });
    fetchVoices.mockResolvedValueOnce(sbv2Models("VoiceModel", { Happy: 0 }));

    await refresh();
    expect(store.get(scope)).toEqual(styleSchema("Happy"));

    fetchVoices.mockRejectedValueOnce(new Error("offline"));
    await expect(refresh()).resolves.toEqual({ kind: "unreachable" });

    expect(store.get(scope)).toEqual(styleSchema("Happy"));
  });

  it("clears the schema when a successful refresh reports none", async () => {
    const store = createVoiceSchemaStore();
    const scope = "style-bert-vits2\nhttp://tts.test\nVoiceModel";
    const refresh = createVoiceListRefresh({
      getEndpoints: endpointsFor("VoiceModel"),
      speakerSelection: fakeStore(),
      voiceSchemaStore: store,
      log: noopLog,
    });
    fetchVoices
      .mockResolvedValueOnce(sbv2Models("VoiceModel", { Happy: 0 }))
      .mockResolvedValueOnce(sbv2Models("VoiceModel"));
    const heard = vi.fn();
    store.subscribe(heard);

    await refresh();
    expect(store.get(scope)).toEqual(styleSchema("Happy"));
    await refresh();

    expect(store.get(scope)).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("reads the schema only for the matching provider, endpoint and model scope", () => {
    const store = createVoiceSchemaStore();
    store.set("style-bert-vits2\nhttp://tts.test\nVoiceModel", styleSchema("Happy"));
    const adapter = TTS_ADAPTERS["style-bert-vits2"];
    const eps = {
      tts_provider: "style-bert-vits2" as const,
      tts_base_url: "http://tts.test/",
      tts_model: "VoiceModel",
    };

    expect(readServerVoiceSchema(store, eps, adapter)).toEqual(styleSchema("Happy"));
    expect(
      readServerVoiceSchema(store, { ...eps, tts_model: "OtherModel" }, adapter),
    ).toBeUndefined();
    expect(
      readServerVoiceSchema(store, { ...eps, tts_base_url: "http://other.test" }, adapter),
    ).toBeUndefined();
    expect(
      readServerVoiceSchema(store, { ...eps, tts_provider: "irodori" }, adapter),
    ).toBeUndefined();
  });
});

describe("createVoiceListRefresh — openai", () => {
  it("lists the built-in voices without a request and re-uploads no local clip", async () => {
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

    expect(fetchVoices).not.toHaveBeenCalled();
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

  it("scopes a custom OpenAI-compatible URL to its own empty voice list", async () => {
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({
        tts_base_url: "http://127.0.0.1:12393/",
        tts_provider: "openai",
      }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(fetchVoices).not.toHaveBeenCalled();
    expect(store.setOwner).toHaveBeenCalledWith({
      provider: "openai",
      endpoint: "http://127.0.0.1:12393",
    });
    expect(store._manifest()).toEqual({ available: [], defaultValue: "" });
  });

  it("keeps the official built-ins after a pasted id at a custom URL", async () => {
    const store = createSpeakerSelection({ defaultValue: "" });
    let endpoints = {
      tts_base_url: "https://api.openai.com",
      tts_provider: "openai" as const,
    };
    const refresh = createVoiceListRefresh({
      getEndpoints: () => endpoints,
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();
    const seen: string[] = [];
    const unsubscribe = store.subscribe((active) => seen.push(active.id));

    endpoints = { tts_base_url: "http://127.0.0.1:12393", tts_provider: "openai" };
    await refresh();
    expect(store.getActiveId()).toBe("");
    expect(seen).not.toContain("alloy");

    store.addUserOption({ id: "alloy", label: "alloy", ref_url: "", source: "user" });
    expect(store.list().map((o) => o.id)).toEqual(["alloy"]);

    endpoints = { tts_base_url: "https://api.openai.com", tts_provider: "openai" };
    await refresh();
    expect(store.list().map((o) => o.id)).toEqual([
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
    unsubscribe();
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
    fetchVoices.mockReturnValueOnce(
      new Promise((resolve) => {
        release = (ids) => resolve(voiceList(...ids));
      }),
    );
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "http://a" }),
      speakerSelection: store,
      log: noopLog,
    });

    const pending = refresh();
    await vi.waitFor(() => expect(fetchVoices).toHaveBeenCalled());
    expect(store.setOwner).toHaveBeenCalledWith({ provider: "irodori" });
    release([]);
    await pending;
  });

  it("re-uploads only the live provider's own lost clips", async () => {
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
    fetchVoices.mockResolvedValue(Response.json({ items: [] }));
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
    fetchVoices.mockResolvedValue(voiceList("shared"));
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
    fetchVoices.mockRejectedValue(new Error("server unreachable"));
    await refresh();

    expect(store._manifest()).toEqual({ available: [], defaultValue: "" });
  });
});

describe("createVoiceListRefresh — re-uploading user voices the server lost", () => {
  const userOpt: SpeakerOption = {
    id: "myvoice",
    label: "My Voice",
    ref_url: "asset://x/clip.mp3",
    source: "user",
    provider: "irodori",
  };

  it("a failed list leaves the manifest untouched and re-uploads nothing", async () => {
    fetchVoices.mockRejectedValue(new Error("server unreachable"));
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
    fetchVoices.mockResolvedValue(voiceList("ナツメ"));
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
    fetchVoices.mockResolvedValue(voiceList("myvoice"));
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
    fetchVoices.mockResolvedValue(
      Response.json({
        items: [
          { _id: "m1", title: "ナツメ" },
          { _id: "m2", title: "ムラサメ" },
        ],
        has_more: false,
      }),
    );
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "https://api.fish.audio", tts_provider: "fish" }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(fetchVoices).toHaveBeenCalledWith(
      "https://api.fish.audio/model?self=true&page_size=100&page_number=1",
      expect.anything(),
    );
    expect(store._manifest().available).toEqual([
      { id: "m1", label: "ナツメ", ref_url: "" },
      { id: "m2", label: "ムラサメ", ref_url: "" },
    ]);
  });

  it("offers no manifest while the provider has no voice API", async () => {
    const store = fakeStore();
    const refresh = createVoiceListRefresh({
      getEndpoints: () => ({ tts_base_url: "https://x", tts_provider: "not-a-provider" as never }),
      speakerSelection: store,
      log: noopLog,
    });

    await refresh();

    expect(fetchVoices).not.toHaveBeenCalled();
    expect(store.setManifest).not.toHaveBeenCalled();
  });
});

describe("wireVoiceListAutoRefresh — endpoints override edits refetch the voice list", () => {
  function fakeSettings(initial: {
    tts_base_url?: string;
    tts_model?: string;
    tts_speaker?: string;
    tts_provider?: "irodori" | "openai" | "style-bert-vits2";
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

  it("refreshes on model edits only for model-specific voice lists", () => {
    const settings = fakeSettings({
      tts_base_url: "http://local",
      tts_provider: "style-bert-vits2",
    });
    const refresh = vi.fn().mockResolvedValue(undefined);
    wireVoiceListAutoRefresh({
      subscribe: settings.subscribe,
      getEndpoints: settings.get,
      refresh,
    });
    settings.set({ ...settings.get(), tts_model: "F2" });
    expect(refresh).toHaveBeenCalledOnce();
    settings.set({ ...settings.get(), tts_provider: "openai" });
    settings.set({ ...settings.get(), tts_model: "tts-1" });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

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
