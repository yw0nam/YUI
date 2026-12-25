import { beforeEach, describe, expect, it, vi } from "vitest";

// Voices-API fakes — wireSpeakerSelection's refreshVoiceList exercises listVoices;
// commitVoiceImport and refreshSpeaker (tests below) exercise upsertVoice directly.
const { deleteVoice, listVoices, upsertVoice } = vi.hoisted(() => ({
  deleteVoice: vi.fn(async () => undefined),
  listVoices: vi.fn<typeof import("../../io/voice/voices/tts-voices").listVoices>(async () => ({
    kind: "ok",
    ids: [],
  })),
  upsertVoice: vi.fn<typeof import("../../io/voice/voices/tts-voices").upsertVoice>(
    async () => undefined,
  ),
}));

const { deleteFishVoice, listFishVoices, upsertFishVoice } = vi.hoisted(() => ({
  deleteFishVoice: vi.fn(async () => undefined),
  listFishVoices: vi.fn<typeof import("../../io/voice/voices/fish-voices").listFishVoices>(
    async () => ({ kind: "ok", voices: [] }),
  ),
  upsertFishVoice: vi.fn(async () => "model_9"),
}));

// voice-import fakes — wireSpeakerSelection's pickVoiceImport/commitVoiceImport exercise these
// directly; keeps the suite off a real Tauri invoke.
const { pickVoiceFile, removeOrphanImport, removeUserVoiceMock, takeDroppedVoiceFile } = vi.hoisted(
  () => ({
    pickVoiceFile: vi.fn<typeof import("../../io/voice/voices/voice-import").pickVoiceFile>(),
    takeDroppedVoiceFile:
      vi.fn<typeof import("../../io/voice/voices/voice-import").takeDroppedVoiceFile>(),
    removeOrphanImport: vi.fn<
      typeof import("../../io/assets/user-asset-import").removeOrphanImport
    >(async (id, remove) => {
      await remove(id);
    }),
    removeUserVoiceMock: vi.fn(async () => undefined),
  }),
);

import type { AppConfig } from "../../config/load";
import type { EndpointsConfig } from "../../contract";
import { createTtsProvider } from "../../io/voice/tts/tts-synth";
import { FishAdapter } from "../../io/voice/tts-providers/fish-adapter";
import { IrodoriAdapter } from "../../io/voice/tts-providers/irodori-adapter";
import { TTS_ADAPTERS } from "../../io/voice/tts-providers/tts-adapters";
import { createVoiceListRefresh } from "../../io/voice/voices/voice-list-refresh";
import { createTtsKeySettings } from "../../settings/backend/api-key-settings";
import type { EndpointOverrides } from "../../settings/backend/endpoints-settings";
import {
  applyAvatarConfig,
  createEffectiveEndpoints,
  type VoiceSpeakerIo,
  wireAvatarSelection,
  wireSpeakerSelection,
  wireVrmSelection,
} from "./wire-avatar";

class TestIrodoriAdapter extends IrodoriAdapter {
  listVoices = async (conn: Parameters<IrodoriAdapter["listVoices"]>[0]) => {
    const result = await listVoices(conn);
    return result.kind === "ok"
      ? { kind: "ok" as const, voices: result.ids.map((id) => ({ id })) }
      : result;
  };
  upsertVoice = upsertVoice;
  removeVoice = deleteVoice;
}

class TestFishAdapter extends FishAdapter {
  listVoices = listFishVoices;
  upsertVoice = upsertFishVoice;
  removeVoice = deleteFishVoice;
}

const testIo: VoiceSpeakerIo = {
  pickVoiceFile,
  takeDroppedVoiceFile,
  removeUserVoice: removeUserVoiceMock,
  renameUserVoice: async (_from, to) => `asset://localhost/app-data/references/${to}/clip.wav`,
  removeOrphanImport,
  adapters: {
    ...TTS_ADAPTERS,
    irodori: new TestIrodoriAdapter(),
    fish: new TestFishAdapter(),
  },
};

const speaker = (deps: Parameters<typeof wireSpeakerSelection>[0]) =>
  wireSpeakerSelection({ io: testIo, ...deps });

// The Rust pick stages the clip under the staging folder the flow named.
const stagedUnder = (stagingId: string) => ({
  staged: {
    id: stagingId,
    label: stagingId,
    ref_url: `asset://localhost/app-data/references/${stagingId}/clip.wav`,
    source: "user" as const,
  },
  seedName: stagingId,
});

const noopLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

describe("wireSpeakerSelection — refreshVoiceList", () => {
  beforeEach(() => {
    listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: [] });
  });

  it("does not call listVoices when tts_base_url is unset", async () => {
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => ({}),
      log: noopLog,
      broadcastSettings: () => {},
    });

    await refreshVoiceList();

    expect(listVoices).not.toHaveBeenCalled();
    speakerSelection.dispose();
  });

  it("feeds the server voice list into the manifest, mapped to id/label/empty ref_url", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["ナツメ", "あやせ"] });
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => ({
        tts_base_url: "http://localhost:8091",
        tts_speaker: "ナツメ",
      }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    await refreshVoiceList();

    expect(listVoices).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "http://localhost:8091" }),
    );
    expect(speakerSelection.list()).toEqual([
      { id: "ナツメ", label: "ナツメ", ref_url: "" },
      { id: "あやせ", label: "あやせ", ref_url: "" },
    ]);
    expect(speakerSelection.getActiveId()).toBe("ナツメ");
    speakerSelection.dispose();
  });

  it("a user-imported voice registered under its own id on the server keeps its label and asset:// ref_url", async () => {
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => ({
        tts_base_url: "http://localhost:8091",
        tts_speaker: "ナツメ",
      }),
      log: noopLog,
      broadcastSettings: () => {},
    });
    speakerSelection.addUserOption({
      id: "myvoice",
      label: "My Voice",
      ref_url: "asset://localhost/app-data/references/myvoice/clip.mp3",
    });

    // The server now also lists "myvoice" — it was registered at import time.
    listVoices.mockResolvedValue({ kind: "ok", ids: ["ナツメ", "myvoice"] });
    await refreshVoiceList();

    const rows = speakerSelection.list().filter((o) => o.id === "myvoice");
    expect(rows).toHaveLength(1); // not duplicated — one row, not two
    expect(rows[0]).toEqual({
      id: "myvoice",
      label: "My Voice",
      ref_url: "asset://localhost/app-data/references/myvoice/clip.mp3",
      source: "user",
      provider: "irodori",
    });
    // Untouched server-only id still lands as a normal server entry.
    expect(speakerSelection.list().find((o) => o.id === "ナツメ")).toEqual({
      id: "ナツメ",
      label: "ナツメ",
      ref_url: "",
    });
    speakerSelection.dispose();
  });

  it("an empty server voice list yields a genuinely empty list — no phantom configured-default entry", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: [] });
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => ({
        tts_base_url: "http://localhost:8091",
        tts_speaker: "ナツメ",
      }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    await refreshVoiceList();

    expect(speakerSelection.list()).toEqual([]);
    expect(speakerSelection.getActiveId()).toBe("");
    speakerSelection.dispose();
  });

  it("does not select a configured tts_speaker absent from a non-empty server list", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["あやせ", "レナ"] });
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => ({
        tts_base_url: "http://localhost:8091",
        tts_speaker: "ナツメ", // configured, but the server doesn't have it
      }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    await refreshVoiceList();

    expect(speakerSelection.list().map((o) => o.id)).toEqual(["あやせ", "レナ"]);
    // Falls back to the first real (non-phantom) entry — never the unregistered configured id.
    expect(speakerSelection.getActiveId()).toBe("あやせ");
    speakerSelection.dispose();
  });

  it("selects the configured tts_speaker when the server list contains it (unchanged from before)", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["あやせ", "ナツメ"] });
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => ({
        tts_base_url: "http://localhost:8091",
        tts_speaker: "ナツメ",
      }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    await refreshVoiceList();

    expect(speakerSelection.getActiveId()).toBe("ナツメ");
    speakerSelection.dispose();
  });

  it("does not let a slow earlier refresh clobber a newer manifest (out-of-order resolution)", async () => {
    // First call is slow and would resolve to a stale, single-voice manifest.
    let resolveSlow: (ids: string[]) => void = () => {};
    const slow = new Promise<{ kind: "ok"; ids: string[] }>((res) => {
      resolveSlow = (ids) => res({ kind: "ok", ids });
    });
    listVoices.mockReturnValueOnce(slow);
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => ({
        tts_base_url: "http://localhost:8091",
        tts_speaker: "ナツメ",
      }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    const first = refreshVoiceList(); // in flight, slow

    // Second call is fast and resolves first with the actually-current manifest.
    listVoices.mockResolvedValueOnce({ kind: "ok", ids: ["ナツメ", "あやせ"] });
    await refreshVoiceList();
    expect(speakerSelection.list().map((o) => o.id)).toEqual(["ナツメ", "あやせ"]);

    // The slow first call now resolves — it must be discarded, not overwrite the newer manifest.
    resolveSlow(["stale-only-voice"]);
    await first;
    expect(speakerSelection.list().map((o) => o.id)).toEqual(["ナツメ", "あやせ"]);

    speakerSelection.dispose();
  });
});

describe("wireSpeakerSelection — pickVoiceImport / commitVoiceImport", () => {
  beforeEach(() => {
    listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: [] });
    upsertVoice.mockReset().mockResolvedValue(undefined);
    pickVoiceFile
      .mockReset()
      .mockImplementation(async (stagingId: string) => stagedUnder(stagingId));
    removeOrphanImport.mockClear();
    removeUserVoiceMock.mockReset().mockResolvedValue(undefined);
  });

  it("pickVoiceImport returns null (cancel) without staging anything", async () => {
    pickVoiceFile.mockResolvedValue(null);
    const { pickVoiceImport, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    const out = await pickVoiceImport();

    expect(out).toBeNull();
    expect(removeUserVoiceMock).not.toHaveBeenCalled();
    speakerSelection.dispose();
  });

  it("pickVoiceImport returns the staged id plus the picked file's seed name", async () => {
    pickVoiceFile.mockResolvedValue({
      staged: { id: "import-9", label: "import-9", ref_url: "asset://x", source: "user" },
      seedName: "ナツメ",
    });
    const { pickVoiceImport, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    const out = await pickVoiceImport();

    expect(out!.stagedId).toMatch(/^import-[0-9a-f-]{36}$/);
    expect(out!.seedName).toBe("ナツメ");
    await out!.discard();
    expect(removeUserVoiceMock).toHaveBeenCalledWith(out!.stagedId);
    speakerSelection.dispose();
  });

  it("commitVoiceImport uploads via upsertVoice and commits the option to the store", async () => {
    const { pickVoiceImport, commitVoiceImport, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    const staged = (await pickVoiceImport())!.stagedId;
    await commitVoiceImport(staged, "myvoice");

    expect(upsertVoice).toHaveBeenCalledOnce();
    expect(upsertVoice.mock.calls[0][0]).toMatchObject({ id: "myvoice" });
    expect(speakerSelection.list().map((o) => o.id)).toContain("myvoice");
    expect(speakerSelection.getActiveId()).toBe("myvoice");
    speakerSelection.dispose();
  });

  it("commitVoiceImport overwrites via upsertVoice when the server already lists the id (duplicate name)", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: ["natsume"] }); // server already has this id — explicit overwrite
    const { pickVoiceImport, commitVoiceImport, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    const staged = (await pickVoiceImport())!.stagedId;
    await commitVoiceImport(staged, "natsume");

    expect(upsertVoice).toHaveBeenCalledOnce();
    expect(upsertVoice.mock.calls[0][0]).toMatchObject({ id: "natsume" });
    expect(speakerSelection.getActiveId()).toBe("natsume");
    speakerSelection.dispose();
  });

  it("on registration failure, cleans up the staged copy and still throws (option never added)", async () => {
    upsertVoice.mockRejectedValue(new Error("server down"));
    const { pickVoiceImport, commitVoiceImport, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    const staged = (await pickVoiceImport())!.stagedId;
    await expect(commitVoiceImport(staged, "myvoice")).rejects.toThrow("server down");

    expect(removeOrphanImport).toHaveBeenCalledWith(
      staged,
      expect.any(Function),
      expect.any(Function),
    );
    expect(removeUserVoiceMock).toHaveBeenCalledWith(staged);
    expect(removeUserVoiceMock).not.toHaveBeenCalledWith("myvoice");
    expect(speakerSelection.list().map((o) => o.id)).not.toContain("myvoice");
    speakerSelection.dispose();
  });

  it("throws and removes the staged copy when tts_base_url is unset", async () => {
    const { pickVoiceImport, commitVoiceImport, speakerSelection } = speaker({
      getEndpoints: () => ({}),
      log: noopLog,
      broadcastSettings: () => {},
    });

    const staged = (await pickVoiceImport())!.stagedId;
    await expect(commitVoiceImport(staged, "myvoice")).rejects.toThrow("tts_base_url");
    expect(removeUserVoiceMock).toHaveBeenCalledWith(staged);
    speakerSelection.dispose();
  });

  // Pins the refreshVoiceList regression fix (excludes source:"user" ids from the server-derived
  // manifest) specifically for the new pick/commit flow: a voice just imported via commitVoiceImport
  // must not get clobbered by a refreshVoiceList triggered right after (e.g. the next panel open).
  it("a voice imported via commitVoiceImport survives a refreshVoiceList right after (next panel open)", async () => {
    listVoices.mockResolvedValue({ kind: "ok", ids: [] }); // not registered yet at commit time
    const { pickVoiceImport, commitVoiceImport, refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    const staged = (await pickVoiceImport())!.stagedId;
    await commitVoiceImport(staged, "myvoice");
    expect(speakerSelection.list().map((o) => o.id)).toContain("myvoice");

    // The server now also lists it (registered at import time) — simulate the next panel open.
    listVoices.mockResolvedValue({ kind: "ok", ids: ["myvoice"] });
    await refreshVoiceList();

    const rows = speakerSelection.list().filter((o) => o.id === "myvoice");
    expect(rows).toHaveLength(1); // not duplicated
    expect(rows[0]).toEqual({
      id: "myvoice",
      label: "myvoice",
      ref_url: "asset://localhost/app-data/references/myvoice/clip.wav",
      source: "user",
      revision: 1,
      provider: "irodori",
    });
    speakerSelection.dispose();
  });
});

describe("createEffectiveEndpoints", () => {
  const overrides = (patch: Partial<EndpointOverrides> = {}): EndpointOverrides => ({
    chat_base_url: "",
    tts_base_url: "",
    tts_model: "",
    chat_model: "",
    chat_model_context_window: "",
    chat_api: "",
    tts_provider: "",
    ...patch,
  });
  const noSttServer = () => ({ stt_base_url: "", stt_model: "", stt_language: "" });
  const bundled = (patch: Partial<EndpointsConfig> = {}): EndpointsConfig => ({
    chat_base_url: "",
    stt_base_url: "",
    tts_base_url: "",
    ...patch,
  });

  // The bug this pins: the settings window read the bundled config directly, so a TTS server set
  // only as a user override left it issuing no requests at all.
  it("layers a user override onto a bundled config that has no URL of its own", () => {
    const getEndpoints = createEffectiveEndpoints({
      getBundled: () => bundled(),
      getOverrides: () => overrides({ tts_base_url: "http://override.test" }),
      getSttServer: noSttServer,
    });

    expect(getEndpoints()?.tts_base_url).toBe("http://override.test");
  });

  it("layers the device-wide STT server over the bundled one", () => {
    const getEndpoints = createEffectiveEndpoints({
      getBundled: () => bundled({ stt_base_url: "http://bundled.test/v1", stt_model: "base" }),
      getOverrides: () => overrides(),
      getSttServer: () => ({
        stt_base_url: "http://stt.test/v1",
        stt_model: "",
        stt_language: "en",
      }),
    });

    expect(getEndpoints()).toMatchObject({
      stt_base_url: "http://stt.test/v1",
      stt_model: "base",
      stt_language: "en",
    });
  });

  it("keeps the bundled value when no override is set", () => {
    const getEndpoints = createEffectiveEndpoints({
      getBundled: () => bundled({ tts_base_url: "http://bundled.test" }),
      getOverrides: () => overrides(),
      getSttServer: noSttServer,
    });

    expect(getEndpoints()?.tts_base_url).toBe("http://bundled.test");
  });

  it("resolves null while the config has not loaded", () => {
    const getEndpoints = createEffectiveEndpoints({
      getBundled: () => null,
      getOverrides: () => overrides({ tts_base_url: "http://override.test" }),
      getSttServer: noSttServer,
    });

    expect(getEndpoints()).toBeNull();
  });

  it("re-reads both sides per call, so a later override edit takes effect", () => {
    let ov = overrides();
    const getEndpoints = createEffectiveEndpoints({
      getBundled: () => bundled(),
      getOverrides: () => ov,
      getSttServer: noSttServer,
    });

    expect(getEndpoints()?.tts_base_url).toBe("");
    ov = overrides({ tts_base_url: "http://override.test" });
    expect(getEndpoints()?.tts_base_url).toBe("http://override.test");
  });

  // Every network consumer of the settings window reaches the server through wireSpeakerSelection,
  // so the override has to survive that composition — not merely the merge in isolation.
  describe("composed into wireSpeakerSelection", () => {
    const overrideOnly = () =>
      createEffectiveEndpoints({
        getBundled: () => bundled(),
        getOverrides: () => overrides({ tts_base_url: "http://override.test" }),
        getSttServer: noSttServer,
      });

    beforeEach(() => {
      listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: ["ナツメ"] });
      upsertVoice.mockReset().mockResolvedValue(undefined);
      pickVoiceFile
        .mockReset()
        .mockImplementation(async (stagingId: string) => stagedUnder(stagingId));
    });

    it("refreshVoiceList reaches the override URL", async () => {
      const { refreshVoiceList, speakerSelection } = speaker({
        getEndpoints: overrideOnly(),
        log: noopLog,
        broadcastSettings: () => {},
      });

      await refreshVoiceList();

      expect(listVoices).toHaveBeenCalledWith(
        expect.objectContaining({ baseUrl: "http://override.test" }),
      );
      speakerSelection.dispose();
    });

    it("refreshSpeaker uploads to the override URL", async () => {
      const { refreshSpeaker, speakerSelection } = speaker({
        getEndpoints: overrideOnly(),
        log: noopLog,
        broadcastSettings: () => {},
      });
      const option = { id: "myvoice", ref_url: "asset://x/clip.wav", source: "user" as const };
      speakerSelection.addUserOption(option);

      await refreshSpeaker(option);

      expect(upsertVoice).toHaveBeenCalledWith(
        expect.objectContaining({ baseUrl: "http://override.test" }),
      );
      speakerSelection.dispose();
    });

    it("commitVoiceImport uploads to the override URL", async () => {
      const { pickVoiceImport, commitVoiceImport, speakerSelection } = speaker({
        getEndpoints: overrideOnly(),
        log: noopLog,
        broadcastSettings: () => {},
      });

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "My Voice");

      expect(upsertVoice).toHaveBeenCalledWith(
        expect.objectContaining({ baseUrl: "http://override.test" }),
      );
      speakerSelection.dispose();
    });

    // The settings window loads its config best-effort, so every consumer has to survive the
    // not-yet-loaded window with its own error rather than dereferencing null.
    it("reports a missing server cleanly while the config has not loaded", async () => {
      const notLoaded = createEffectiveEndpoints({
        getBundled: () => null,
        getOverrides: () => overrides(),
        getSttServer: noSttServer,
      });
      const {
        refreshVoiceList,
        refreshSpeaker,
        pickVoiceImport,
        commitVoiceImport,
        speakerSelection,
      } = speaker({
        getEndpoints: notLoaded,
        log: noopLog,
        broadcastSettings: () => {},
      });

      await expect(refreshVoiceList()).resolves.toEqual({ kind: "skipped" });
      expect(listVoices).not.toHaveBeenCalled();

      await expect(
        refreshSpeaker({ id: "myvoice", ref_url: "asset://x/clip.wav" }),
      ).rejects.toThrow("voice refresh requires tts_base_url");

      const staged = (await pickVoiceImport())!.stagedId;
      await expect(commitVoiceImport(staged, "My Voice")).rejects.toThrow(
        "voice import requires tts_base_url",
      );
      expect(upsertVoice).not.toHaveBeenCalled();

      speakerSelection.dispose();
    });
  });

  // The settings window's voice list is the only place a speaker can be picked, so an
  // override-only TTS server has to reach listVoices for the picker to populate at all.
  it("carries the override all the way into the voice-list request", async () => {
    const getEndpoints = createEffectiveEndpoints({
      getBundled: () => bundled(),
      getOverrides: () => overrides({ tts_base_url: "http://override.test" }),
      getSttServer: noSttServer,
    });
    const refreshVoiceList = createVoiceListRefresh({
      getEndpoints,
      speakerSelection: {
        listUser: () => [],
        setManifest: () => {},
        setOwner: () => {},
        reloadFromStorage: () => {},
      },
      adapters: testIo.adapters,
      log: noopLog,
    });

    await refreshVoiceList();

    expect(listVoices).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "http://override.test" }),
    );
  });
});

describe("wireSpeakerSelection — swapSpeaker / refreshSpeaker", () => {
  const USER_VOICE = {
    id: "myvoice",
    label: "My Voice",
    ref_url: "asset://localhost/app-data/references/myvoice/clip.wav",
    source: "user" as const,
  };

  beforeEach(() => {
    deleteVoice.mockReset().mockResolvedValue(undefined);
    listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: [] });
    upsertVoice.mockReset().mockResolvedValue(undefined);
    removeUserVoiceMock.mockReset().mockResolvedValue(undefined);
  });

  // Voices live on the server across restarts, so selecting one is a store commit and nothing else.
  it("swapSpeaker commits the selection without any upload", async () => {
    const { swapSpeaker, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });
    speakerSelection.addUserOption(USER_VOICE);

    await swapSpeaker(USER_VOICE);

    expect(upsertVoice).not.toHaveBeenCalled();
    expect(speakerSelection.getActiveId()).toBe("myvoice");
    speakerSelection.dispose();
  });

  it("refreshSpeaker re-uploads the clip and bumps the persisted revision", async () => {
    const { refreshSpeaker, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });
    speakerSelection.addUserOption({ ...USER_VOICE, revision: 2 });

    await refreshSpeaker({ ...USER_VOICE, revision: 2 });

    expect(upsertVoice).toHaveBeenCalledOnce();
    expect(upsertVoice.mock.calls[0][0]).toMatchObject({
      baseUrl: "http://localhost:8091",
      id: "myvoice",
      refUrl: USER_VOICE.ref_url,
    });
    expect(speakerSelection.list().find((o) => o.id === "myvoice")?.revision).toBe(3);
    speakerSelection.dispose();
  });

  it("refreshSpeaker starts the revision at 1 for a never-refreshed voice", async () => {
    const { refreshSpeaker, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });
    speakerSelection.addUserOption(USER_VOICE);

    await refreshSpeaker(USER_VOICE);

    expect(speakerSelection.list().find((o) => o.id === "myvoice")?.revision).toBe(1);
    speakerSelection.dispose();
  });

  it("refreshSpeaker leaves the revision alone when the upload fails", async () => {
    upsertVoice.mockRejectedValue(new Error("server down"));
    const { refreshSpeaker, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });
    speakerSelection.addUserOption({ ...USER_VOICE, revision: 2 });

    await expect(refreshSpeaker({ ...USER_VOICE, revision: 2 })).rejects.toThrow("server down");

    expect(speakerSelection.list().find((o) => o.id === "myvoice")?.revision).toBe(2);
    speakerSelection.dispose();
  });

  it("refreshSpeaker throws when tts_base_url is unset", async () => {
    const { refreshSpeaker, speakerSelection } = speaker({
      getEndpoints: () => ({}),
      log: noopLog,
      broadcastSettings: () => {},
    });

    await expect(refreshSpeaker(USER_VOICE)).rejects.toThrow("tts_base_url");
    expect(upsertVoice).not.toHaveBeenCalled();
    speakerSelection.dispose();
  });

  it("removes the server voice before deleting the local reference clip", async () => {
    const { removeVoice, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      getApiKey: async () => "sk-tts",
      log: noopLog,
      broadcastSettings: () => {},
    });
    speakerSelection.addUserOption(USER_VOICE);

    await removeVoice("myvoice");

    expect(deleteVoice).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "http://localhost:8091",
        id: "myvoice",
        getApiKey: expect.any(Function),
      }),
    );
    expect(deleteVoice.mock.invocationCallOrder[0]).toBeLessThan(
      removeUserVoiceMock.mock.invocationCallOrder[0],
    );
    speakerSelection.dispose();
  });

  it("deletes a bundled (server-listed) voice on the server without touching local clips", async () => {
    const { removeVoice, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });
    speakerSelection.setManifest({
      available: [{ id: "natsume", label: "natsume", ref_url: "" }],
      defaultValue: "natsume",
    });

    await removeVoice("natsume");

    expect(deleteVoice).toHaveBeenCalledWith(expect.objectContaining({ id: "natsume" }));
    expect(removeUserVoiceMock).not.toHaveBeenCalled();
    speakerSelection.dispose();
  });

  it("does not delete the local reference clip when the server delete fails", async () => {
    deleteVoice.mockRejectedValue(new Error("server down"));
    const { removeVoice, speakerSelection } = speaker({
      getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
      log: noopLog,
      broadcastSettings: () => {},
    });

    await expect(removeVoice("myvoice")).rejects.toThrow("server down");

    expect(removeUserVoiceMock).not.toHaveBeenCalled();
    speakerSelection.dispose();
  });
});

describe("wireAvatarSelection — voice list refresh", () => {
  it("refreshes on a disk config change only when a TTS field moves", async () => {
    let eps: EndpointsConfig = {
      chat_base_url: "http://chat.test",
      stt_base_url: "",
      tts_base_url: "http://tts.test",
    };
    let notifyConfig: () => void = () => {};
    wireAvatarSelection({
      renderer: {} as never,
      getEndpoints: () => eps,
      getTtsKey: async () => undefined,
      endpointsSettings: { subscribe: () => () => {} },
      ttsKeySettings: { subscribe: () => () => {} },
      config: {
        subscribe: (cb) => {
          notifyConfig = () => cb({} as never, new Set(["endpoints"]));
          return () => {};
        },
      },
      io: testIo,
      log: noopLog,
      broadcastSettings: () => {},
      register: () => {},
    });
    listVoices.mockClear();

    eps = { ...eps, chat_base_url: "http://other.test" };
    notifyConfig();
    expect(listVoices).not.toHaveBeenCalled();

    eps = { ...eps, tts_base_url: "http://tts2.test" };
    notifyConfig();
    await vi.waitFor(() => expect(listVoices).toHaveBeenCalledOnce());
  });

  it("refetches once when the TTS key is entered after a list the server refused", async () => {
    const ttsKeySettings = createTtsKeySettings({ storage: { load: () => null, save: () => {} } });
    listFishVoices
      .mockReset()
      .mockImplementation(async (opts) =>
        (await opts.getApiKey?.())
          ? { kind: "ok", voices: [{ id: "own1", label: "Own" }] }
          : { kind: "refused" },
      );
    const { speaker } = wireAvatarSelection({
      renderer: {} as never,
      getEndpoints: () => ({
        chat_base_url: "",
        stt_base_url: "",
        tts_base_url: "https://api.fish.audio",
        tts_provider: "fish",
      }),
      getTtsKey: async () => ttsKeySettings.get().apiKey || undefined,
      endpointsSettings: { subscribe: () => () => {} },
      ttsKeySettings,
      config: { subscribe: () => () => {} },
      io: testIo,
      log: noopLog,
      broadcastSettings: () => {},
      register: () => {},
    });
    await speaker.refreshVoiceList();
    expect(speaker.speakerSelection.list()).toEqual([]);

    ttsKeySettings.setApiKey("fish-key");

    await vi.waitFor(() =>
      expect(speaker.speakerSelection.list().map((o) => o.id)).toEqual(["own1"]),
    );
    expect(listFishVoices).toHaveBeenCalledTimes(2);
    speaker.speakerSelection.dispose();
  });
});

describe("wireSpeakerSelection — openai", () => {
  const OPENAI: EndpointsConfig = {
    chat_base_url: "",
    stt_base_url: "",
    tts_base_url: "https://api.openai.com",
    tts_provider: "openai",
    tts_model: "gpt-4o-mini-tts",
  };

  beforeEach(() => {
    deleteVoice.mockReset().mockResolvedValue(undefined);
    listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: [] });
    upsertVoice.mockReset().mockResolvedValue(undefined);
  });

  it("lists the built-in voices and makes synthesis ready without a voices request", async () => {
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => OPENAI,
      log: noopLog,
      broadcastSettings: () => {},
    });

    await refreshVoiceList();

    expect(listVoices).not.toHaveBeenCalled();
    expect(speakerSelection.list()).toHaveLength(13);
    const provider = createTtsProvider({
      getEndpoints: () => OPENAI,
      getActiveSpeaker: () => speakerSelection.getActive(),
      getServerVoiceSchema: () => undefined,
      selectFetch: async () => undefined,
    });
    expect(provider.isReady()).toBe(true);
    speakerSelection.dispose();
  });

  it("hides user imports under openai, so the synth speaks a built-in voice, and shows them again on irodori", async () => {
    const IRODORI: EndpointsConfig = {
      ...OPENAI,
      tts_provider: "irodori",
      tts_model: "irodori-tts",
    };
    let eps = IRODORI;
    const { refreshVoiceList, speakerSelection } = speaker({
      getEndpoints: () => eps,
      log: noopLog,
      broadcastSettings: () => {},
    });
    const myVoice = { id: "myvoice", label: "My Voice", ref_url: "asset://x/clip.wav" };
    speakerSelection.addUserOption(myVoice);
    // The server lists the import under its own id.
    listVoices.mockResolvedValue({ kind: "ok", ids: ["natsume", "myvoice"] });
    await refreshVoiceList();
    speakerSelection.select("myvoice");
    expect(speakerSelection.getActiveId()).toBe("myvoice");

    eps = OPENAI;
    await refreshVoiceList();

    const ids = speakerSelection.list().map((o) => o.id);
    expect(ids).toHaveLength(13);
    expect(ids).not.toContain("myvoice");
    const fetchMock = vi.fn(
      async (_url: string, _init: RequestInit) =>
        ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1) }) as Response,
    );
    const provider = createTtsProvider({
      getEndpoints: () => eps,
      getActiveSpeaker: () => speakerSelection.getActive(),
      getServerVoiceSchema: () => undefined,
      selectFetch: async () => fetchMock as unknown as typeof fetch,
    });
    await provider.synth("hi");
    const voice = JSON.parse(fetchMock.mock.calls[0][1].body as string).voice;
    expect(ids).toContain(voice);

    eps = IRODORI;
    await refreshVoiceList();

    expect(speakerSelection.list().find((o) => o.id === "myvoice")).toMatchObject({
      label: "My Voice",
      source: "user",
    });
    expect(speakerSelection.getActiveId()).toBe("myvoice");
    speakerSelection.dispose();
  });

  it("turns voice import, delete and re-upload off", async () => {
    let eps: EndpointsConfig = { ...OPENAI, tts_provider: "irodori" };
    const { canManageVoices, removeVoice, refreshSpeaker, speakerSelection } = speaker({
      getEndpoints: () => eps,
      log: noopLog,
      broadcastSettings: () => {},
    });
    expect(canManageVoices()).toBe(true);

    eps = OPENAI;

    expect(canManageVoices()).toBe(false);
    await expect(removeVoice("alloy")).rejects.toThrow("openai");
    await expect(
      refreshSpeaker({ id: "myvoice", ref_url: "asset://x/clip.wav", source: "user" }),
    ).rejects.toThrow("openai");
    expect(deleteVoice).not.toHaveBeenCalled();
    expect(upsertVoice).not.toHaveBeenCalled();
    speakerSelection.dispose();
  });
});

describe("wireSpeakerSelection — voices belong to the provider that owns them", () => {
  const at = (provider: "irodori" | "openai" | "fish"): EndpointsConfig => ({
    chat_base_url: "",
    stt_base_url: "",
    tts_base_url: "https://tts.test",
    tts_provider: provider,
  });

  beforeEach(() => {
    listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: ["natsume"] });
    upsertVoice.mockReset().mockResolvedValue(undefined);
    deleteVoice.mockReset().mockResolvedValue(undefined);
    listFishVoices
      .mockReset()
      .mockResolvedValue({ kind: "ok", voices: [{ id: "own1", label: "Own" }] });
    upsertFishVoice.mockReset().mockResolvedValue("model_9");
    deleteFishVoice.mockReset().mockResolvedValue(undefined);
    removeUserVoiceMock.mockReset().mockResolvedValue(undefined);
  });

  function wire(start: EndpointsConfig) {
    const endpoints = { current: start };
    const wired = speaker({
      getEndpoints: () => endpoints.current,
      log: noopLog,
      broadcastSettings: () => {},
    });
    return { ...wired, endpoints };
  }

  it("keeps a pasted Fish id off the irodori list and restores it on fish", async () => {
    const { refreshVoiceList, speakerSelection, endpoints } = wire(at("fish"));
    await refreshVoiceList();
    speakerSelection.addUserOption({
      id: "libvoice",
      label: "libvoice",
      ref_url: "",
      source: "user",
    });
    speakerSelection.select("libvoice");

    endpoints.current = at("openai");
    await refreshVoiceList();
    endpoints.current = at("irodori");
    await refreshVoiceList();

    expect(speakerSelection.list().map((o) => o.id)).not.toContain("libvoice");
    expect(speakerSelection.getActiveId()).not.toBe("libvoice");
    expect(upsertVoice).not.toHaveBeenCalled();

    endpoints.current = at("fish");
    await refreshVoiceList();

    expect(speakerSelection.list().map((o) => o.id)).toContain("libvoice");
    expect(speakerSelection.getActiveId()).toBe("libvoice");
    speakerSelection.dispose();
  });

  it("removes a pasted id locally without a server delete", async () => {
    const { refreshVoiceList, removeVoice, speakerSelection } = wire(at("fish"));
    await refreshVoiceList();
    speakerSelection.addUserOption({
      id: "libvoice",
      label: "libvoice",
      ref_url: "",
      source: "user",
    });

    await removeVoice("libvoice");

    expect(deleteFishVoice).not.toHaveBeenCalled();
    expect(removeUserVoiceMock).not.toHaveBeenCalled();
    speakerSelection.dispose();
  });

  it("re-uploads a clip only under a provider whose upload keeps the voice id", async () => {
    const { canReuploadVoices, refreshSpeaker, speakerSelection, endpoints } = wire(at("irodori"));
    expect(canReuploadVoices()).toBe(true);

    endpoints.current = at("fish");

    expect(canReuploadVoices()).toBe(false);
    await expect(
      refreshSpeaker({ id: "own1", ref_url: "asset://x/clip.wav", source: "user" }),
    ).rejects.toThrow("fish");
    expect(upsertFishVoice).not.toHaveBeenCalled();
    speakerSelection.dispose();
  });

  it("leaves the store alone when the provider changed while a re-upload ran", async () => {
    const { refreshSpeaker, speakerSelection, endpoints } = wire(at("irodori"));
    const mine = {
      id: "mine",
      ref_url: "asset://x/mine.wav",
      source: "user" as const,
      revision: 2,
    };
    speakerSelection.addUserOption(mine);
    upsertVoice.mockImplementation(async () => {
      endpoints.current = at("fish");
    });

    await refreshSpeaker(mine);

    expect(speakerSelection.listUser().find((o) => o.id === "mine")?.revision).toBe(2);
    speakerSelection.dispose();
  });
});

describe("applyAvatarConfig — face hold", () => {
  it("sets the face hold from avatar.tap.touch_emotion_hold_ms", () => {
    const setFaceHoldMs = vi.fn();
    const cfg = {
      emotionRegistry: {},
      avatar: {
        tap: { touch_emotion_hold_ms: 4321 },
        framing: {},
        gaze: {},
        attention: {},
        hit_test: { alpha_threshold: 0.4 },
        available: [],
        vrm_url: "/vrms/x.vrm",
      },
    } as unknown as AppConfig;

    applyAvatarConfig({
      cfg,
      renderer: {
        setEmotionRegistry: vi.fn(),
        setFaceHoldMs,
        setFraming: vi.fn(),
        setGaze: vi.fn(),
        setAttention: vi.fn(),
        setHitTestThreshold: vi.fn(),
      } as never,
      vrmSelection: { setManifest: vi.fn() },
    });

    expect(setFaceHoldMs).toHaveBeenCalledExactlyOnceWith(4321);
  });

  it("sets attention from avatar.attention", () => {
    const setAttention = vi.fn();
    const attention = { composing_roll_deg: 5 };
    const cfg = {
      emotionRegistry: {},
      avatar: {
        tap: { touch_emotion_hold_ms: 4321 },
        framing: {},
        gaze: {},
        attention,
        hit_test: { alpha_threshold: 0.4 },
        available: [],
        vrm_url: "/vrms/x.vrm",
      },
    } as unknown as AppConfig;

    applyAvatarConfig({
      cfg,
      renderer: {
        setEmotionRegistry: vi.fn(),
        setFaceHoldMs: vi.fn(),
        setFraming: vi.fn(),
        setGaze: vi.fn(),
        setAttention,
        setHitTestThreshold: vi.fn(),
      } as never,
      vrmSelection: { setManifest: vi.fn() },
    });

    expect(setAttention).toHaveBeenCalledExactlyOnceWith(attention);
  });
});

describe("wireVrmSelection — onVrmLoaded", () => {
  it("announces each finished VRM load, and not a failed one", async () => {
    const loadVRM = vi
      .fn()
      .mockResolvedValueOnce({ metaName: null })
      .mockRejectedValueOnce(new Error("bad vrm"));
    const wired = wireVrmSelection({
      renderer: { loadVRM } as never,
      log: noopLog,
      broadcastSettings: () => {},
    });
    const heard = vi.fn();
    const subscribe = (wired as unknown as { onVrmLoaded?: (cb: () => void) => void }).onVrmLoaded;
    subscribe?.(heard);

    await wired.loadVrmSerialized("/vrms/AvatarSample_A.vrm");
    expect(heard).toHaveBeenCalledTimes(1);

    await expect(wired.loadVrmSerialized("/vrms/broken.vrm")).rejects.toThrow("bad vrm");
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe("wireVrmSelection — the portrait request", () => {
  it("asks for a portrait only when wanted and hands the load result to the listener", async () => {
    const loadVRM = vi
      .fn()
      .mockResolvedValueOnce({ metaName: "Mio" })
      .mockResolvedValueOnce({ metaName: "Mio", portrait: "data:image/png;base64,AAAA" });
    let wanted = false;
    const wired = wireVrmSelection({
      renderer: { loadVRM } as never,
      log: noopLog,
      broadcastSettings: () => {},
      wantsPortrait: () => wanted,
    });
    const heard = vi.fn();
    wired.onVrmLoaded(heard);

    await wired.loadVrmSerialized("/vrms/AvatarSample_A.vrm");
    expect(loadVRM).toHaveBeenLastCalledWith("/vrms/AvatarSample_A.vrm", { portrait: false });
    expect(heard).toHaveBeenLastCalledWith({ metaName: "Mio" });

    wanted = true;
    await wired.loadVrmSerialized("/vrms/AvatarSample_A.vrm");
    expect(loadVRM).toHaveBeenLastCalledWith("/vrms/AvatarSample_A.vrm", { portrait: true });
    expect(heard).toHaveBeenLastCalledWith({
      metaName: "Mio",
      portrait: "data:image/png;base64,AAAA",
    });
  });
});

describe("wireVrmSelection — a throwing onVrmLoaded listener", () => {
  it("does not reject the load or skip the next listener", async () => {
    const wired = wireVrmSelection({
      renderer: { loadVRM: vi.fn(async () => ({ metaName: null })) } as never,
      log: noopLog,
      broadcastSettings: () => {},
    });
    const second = vi.fn();
    wired.onVrmLoaded(() => {
      throw new Error("boom");
    });
    wired.onVrmLoaded(second);

    await expect(wired.loadVrmSerialized("/vrms/AvatarSample_A.vrm")).resolves.toEqual({
      metaName: null,
    });
    expect(second).toHaveBeenCalledOnce();
  });
});
