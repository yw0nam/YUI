import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TtsProviderName } from "../../../contract";
import { voiceIdFromName } from "../../assets/safe-id";
import { FishAdapter } from "../tts-providers/fish-adapter";
import { IrodoriAdapter } from "../tts-providers/irodori-adapter";
import { TTS_ADAPTERS } from "../tts-providers/tts-adapters";
import { createSpeakerSelection, type SpeakerOption } from "./speaker-selection";
import { createVoiceImportFlow, type VoiceImportIo } from "./voice-import-flow";

const listVoices = vi.fn<typeof import("./tts-voices").listVoices>(async () => ({
  kind: "ok",
  ids: [],
}));
const upsertVoice = vi.fn<typeof import("./tts-voices").upsertVoice>(async () => undefined);
const deleteVoice = vi.fn<typeof import("./tts-voices").deleteVoice>(async () => undefined);
const listFishVoices = vi.fn<typeof import("./fish-voices").listFishVoices>(async () => ({
  kind: "ok",
  voices: [],
}));
const upsertFishVoice = vi.fn<typeof import("./fish-voices").upsertFishVoice>(async () => "model");
const deleteFishVoice = vi.fn<typeof import("./fish-voices").deleteFishVoice>(
  async () => undefined,
);

const pickVoiceFile = vi.fn<typeof import("./voice-import").pickVoiceFile>();
const takeDroppedVoiceFile = vi.fn<typeof import("./voice-import").takeDroppedVoiceFile>();
const renameUserVoice = vi.fn<typeof import("./voice-import").renameUserVoice>();
const removeUserVoice = vi.fn<typeof import("./voice-import").removeUserVoice>(
  async () => undefined,
);
const removeOrphanImport = vi.fn<
  typeof import("../../assets/user-asset-import").removeOrphanImport
>(async (id, remove) => {
  await remove(id);
});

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

const testIo: VoiceImportIo = {
  pickVoiceFile,
  takeDroppedVoiceFile,
  removeUserVoice,
  renameUserVoice,
  removeOrphanImport,
  adapters: {
    ...TTS_ADAPTERS,
    irodori: new TestIrodoriAdapter(),
    fish: new TestFishAdapter(),
  },
  selectFetch: async () => undefined,
};

const noopLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

const IMPORTED = {
  id: "myvoice",
  label: "My Voice",
  ref_url: "asset://localhost/app-data/references/myvoice/clip.wav",
  source: "user" as const,
};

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

function fakeStore(stored: SpeakerOption[] = []) {
  return {
    list: vi.fn(() => [] as SpeakerOption[]),
    listUser: vi.fn(() => stored),
    addUserOption: vi.fn(),
    select: vi.fn(),
  };
}

// Explicit arg, no default — build(undefined) must mean "no base url", not "fall back to one".
function build(
  baseUrl: string | undefined,
  provider?: TtsProviderName,
  stored: SpeakerOption[] = [],
) {
  const speakerSelection = fakeStore(stored);
  const endpoints = { tts_base_url: baseUrl, tts_provider: provider };
  const flow = createVoiceImportFlow({
    getEndpoints: () => endpoints,
    speakerSelection,
    io: testIo,
    log: noopLog,
  });
  return { ...flow, speakerSelection, endpoints };
}

describe("createVoiceImportFlow", () => {
  beforeEach(() => {
    listVoices.mockReset().mockResolvedValue({ kind: "ok", ids: [] });
    upsertVoice.mockReset().mockResolvedValue(undefined);
    deleteVoice.mockReset().mockResolvedValue(undefined);
    listFishVoices.mockReset().mockResolvedValue({ kind: "ok", voices: [] });
    upsertFishVoice.mockReset().mockResolvedValue("model");
    deleteFishVoice.mockReset().mockResolvedValue(undefined);
    pickVoiceFile
      .mockReset()
      .mockImplementation(async (stagingId: string) => stagedUnder(stagingId));
    takeDroppedVoiceFile
      .mockReset()
      .mockImplementation(async (stagingId: string) => stagedUnder(stagingId));
    renameUserVoice
      .mockReset()
      .mockImplementation(
        async (_from: string, to: string) => `asset://localhost/app-data/references/${to}/clip.wav`,
      );
    removeOrphanImport.mockClear();
    removeUserVoice.mockReset().mockResolvedValue(undefined);
    noopLog.error.mockClear();
  });

  describe("fish — the same file an Irodori voice was imported from", () => {
    const NATSUME: SpeakerOption = {
      id: "natsume",
      label: "natsume",
      ref_url: "asset://localhost/app-data/references/natsume/clip.wav",
      source: "user",
      provider: "irodori",
    };
    it("stages the copy under a unique id and moves it to the model id, never touching natsume", async () => {
      upsertFishVoice.mockResolvedValue("model9");
      renameUserVoice.mockResolvedValue("asset://localhost/app-data/references/model9/clip.wav");
      const { pickVoiceImport, commitVoiceImport, speakerSelection } = build(
        "https://api.fish.audio",
        "fish",
        [NATSUME],
      );

      const staged = (await pickVoiceImport())!.stagedId;
      expect(staged).not.toBe("natsume");
      await commitVoiceImport(staged, "natsume");

      expect(staged).toMatch(/^import-[0-9a-f-]{36}$/);
      expect(upsertFishVoice.mock.calls[0][0]).toMatchObject({ name: "natsume" });
      expect(renameUserVoice).toHaveBeenCalledWith(staged, "model9");
      expect(removeUserVoice).not.toHaveBeenCalledWith("natsume");
      expect(speakerSelection.addUserOption).toHaveBeenCalledWith(
        expect.objectContaining({ id: "model9", label: "natsume", provider: "fish" }),
      );
    });

    it("cleans up only the staged copy when the upload fails", async () => {
      upsertFishVoice.mockRejectedValue(new Error("HTTP 400: invalid audio"));
      const { pickVoiceImport, commitVoiceImport } = build("https://api.fish.audio", "fish", [
        NATSUME,
      ]);

      const staged = (await pickVoiceImport())!.stagedId;
      await expect(commitVoiceImport(staged, "natsume")).rejects.toThrow("HTTP 400: invalid audio");

      expect(removeUserVoice).toHaveBeenCalledWith(staged);
      expect(removeUserVoice).not.toHaveBeenCalledWith("natsume");
    });

    it("commits nothing and leaves no folder when the server changes during the rename", async () => {
      upsertFishVoice.mockResolvedValue("model9");
      const { pickVoiceImport, commitVoiceImport, speakerSelection, endpoints } = build(
        "https://api.fish.audio",
        "fish",
      );
      renameUserVoice.mockImplementation(async () => {
        endpoints.tts_base_url = "https://fish.other";
        return "asset://localhost/app-data/references/model9/clip.wav";
      });

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "natsume");

      expect(speakerSelection.addUserOption).not.toHaveBeenCalled();
      expect(speakerSelection.select).not.toHaveBeenCalled();
      expect(removeUserVoice).toHaveBeenCalledWith("model9");
    });
  });

  describe("fish", () => {
    it("uploads the multipart import, moves the clip to the server-assigned _id and selects it", async () => {
      upsertFishVoice.mockResolvedValue("model_9");
      renameUserVoice.mockResolvedValue("asset://localhost/app-data/references/model_9/clip.wav");
      const { pickVoiceImport, commitVoiceImport, speakerSelection } = build(
        "https://api.fish.audio",
        "fish",
      );

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "My Voice");

      expect(upsertFishVoice).toHaveBeenCalledOnce();
      expect(upsertFishVoice.mock.calls[0][0]).toMatchObject({
        baseUrl: "https://api.fish.audio",
        name: "My Voice",
        refUrl: `asset://localhost/app-data/references/${staged}/clip.wav`,
      });
      expect(upsertVoice).not.toHaveBeenCalled();
      expect(renameUserVoice).toHaveBeenCalledWith(staged, "model_9");
      expect(speakerSelection.addUserOption).toHaveBeenCalledWith({
        ...IMPORTED,
        id: "model_9",
        ref_url: "asset://localhost/app-data/references/model_9/clip.wav",
        revision: 1,
        provider: "fish",
      });
      expect(speakerSelection.select).toHaveBeenCalledWith("model_9");
    });

    it("adds and selects nothing when the provider changed while the upload ran", async () => {
      const { pickVoiceImport, commitVoiceImport, speakerSelection, endpoints } = build(
        "https://api.fish.audio",
        "fish",
      );
      upsertFishVoice.mockImplementation(async () => {
        endpoints.tts_provider = "irodori";
        return "model_9";
      });

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "My Voice");

      expect(speakerSelection.addUserOption).not.toHaveBeenCalled();
      expect(speakerSelection.select).not.toHaveBeenCalled();
      expect(renameUserVoice).not.toHaveBeenCalled();
      expect(removeUserVoice).toHaveBeenCalledWith(pickVoiceFile.mock.calls[0][0]);
      expect(removeUserVoice).not.toHaveBeenCalledWith("natsume");
    });

    it("cleans up the orphan copy and rethrows when the upload fails", async () => {
      upsertFishVoice.mockRejectedValue(new Error("HTTP 400: invalid audio"));
      const { pickVoiceImport, commitVoiceImport, speakerSelection } = build(
        "https://api.fish.audio",
        "fish",
      );

      const staged = (await pickVoiceImport())!.stagedId;
      await expect(commitVoiceImport(staged, "My Voice")).rejects.toThrow("invalid audio");

      expect(removeUserVoice).toHaveBeenCalledWith(pickVoiceFile.mock.calls[0][0]);
      expect(speakerSelection.addUserOption).not.toHaveBeenCalled();
      expect(speakerSelection.select).not.toHaveBeenCalled();
    });
  });

  describe("pickVoiceImport", () => {
    it("returns null on cancel without staging anything", async () => {
      pickVoiceFile.mockResolvedValue(null);
      const { pickVoiceImport } = build("http://localhost:8091");

      expect(await pickVoiceImport()).toBeNull();
      expect(removeUserVoice).not.toHaveBeenCalled();
    });

    it("stages the copy under import-<uuid> and returns its id with the seed name", async () => {
      pickVoiceFile.mockResolvedValue({
        staged: { id: "import-9", label: "import-9", ref_url: "asset://x", source: "user" },
        seedName: "ナツメ",
      });
      const { pickVoiceImport } = build("http://localhost:8091");

      const out = await pickVoiceImport();

      expect(pickVoiceFile).toHaveBeenCalledWith(expect.stringMatching(/^import-[0-9a-f-]{36}$/));
      expect(out!.stagedId).toMatch(/^import-[0-9a-f-]{36}$/);
      expect(out!.seedName).toBe("ナツメ");
    });

    it("discard() removes the staged copy under its id", async () => {
      const { pickVoiceImport } = build("http://localhost:8091");

      const picked = await pickVoiceImport();
      await picked!.discard();

      expect(removeUserVoice).toHaveBeenCalledWith(pickVoiceFile.mock.calls[0][0]);
    });

    it("blocks an id another provider holds in any case, and clears its own provider's id", async () => {
      const held: SpeakerOption = {
        id: "Natsume",
        label: "natsume",
        ref_url: "",
        source: "user",
        provider: "fish",
      };
      const own: SpeakerOption = {
        id: "ayase",
        label: "ayase",
        ref_url: "",
        source: "user",
        provider: "irodori",
      };
      const { pickVoiceImport } = build("http://localhost:8091", "irodori", [held, own]);

      const picked = (await pickVoiceImport())!;

      expect(picked.isIdBlocked("natsume")).toBe(true);
      expect(picked.isIdBlocked("ayase")).toBe(false);
    });
  });

  describe("dropVoiceImport", () => {
    it("stages the dropped file's copy under import-<uuid>", async () => {
      const { dropVoiceImport } = build("http://localhost:8091");

      const out = await dropVoiceImport();

      expect(takeDroppedVoiceFile).toHaveBeenCalledWith(
        expect.stringMatching(/^import-[0-9a-f-]{36}$/),
      );
      expect(out!.stagedId).toMatch(/^import-[0-9a-f-]{36}$/);
    });
  });

  describe("commitVoiceImport", () => {
    it("uploads the clip with upsertVoice and adds + selects the option", async () => {
      const { pickVoiceImport, commitVoiceImport, speakerSelection } =
        build("http://localhost:8091");

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "myvoice");

      expect(upsertVoice).toHaveBeenCalledOnce();
      expect(upsertVoice.mock.calls[0][0]).toMatchObject({
        baseUrl: "http://localhost:8091",
        id: "myvoice",
      });
      expect(speakerSelection.addUserOption).toHaveBeenCalledWith({
        ...IMPORTED,
        label: "myvoice",
        revision: 1,
        provider: "irodori",
      });
      expect(speakerSelection.select).toHaveBeenCalledWith("myvoice");
    });

    it("derives the id from a typed name that is not itself an id, and keeps the name as the label", async () => {
      const id = voiceIdFromName("My Voice");
      renameUserVoice.mockResolvedValue(`asset://localhost/app-data/references/${id}/clip.wav`);
      const { pickVoiceImport, commitVoiceImport, speakerSelection } =
        build("http://localhost:8091");

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "My Voice");

      expect(id).not.toBe("My Voice");
      expect(upsertVoice.mock.calls[0][0]).toMatchObject({ id, name: "My Voice" });
      expect(removeUserVoice).toHaveBeenCalledWith(id);
      expect(renameUserVoice).toHaveBeenCalledWith(staged, id);
      expect(speakerSelection.addUserOption).toHaveBeenCalledWith(
        expect.objectContaining({ id, label: "My Voice" }),
      );
    });

    it("stores the replaced clip of a same-name re-import when the server changes during the move, selecting nothing", async () => {
      const stored: SpeakerOption = { ...IMPORTED, provider: "irodori" };
      const { pickVoiceImport, commitVoiceImport, speakerSelection, endpoints } = build(
        "http://localhost:8091",
        "irodori",
        [stored],
      );
      renameUserVoice.mockImplementation(async () => {
        endpoints.tts_base_url = "http://localhost:9999";
        return "asset://localhost/app-data/references/myvoice/clip.mp3";
      });

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "myvoice");

      expect(speakerSelection.addUserOption).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "myvoice",
          ref_url: "asset://localhost/app-data/references/myvoice/clip.mp3",
        }),
      );
      expect(speakerSelection.select).not.toHaveBeenCalled();
      expect(removeUserVoice).toHaveBeenCalledTimes(1);
    });

    it("hands upsertVoice the TTS key resolver so a gated server still accepts the upload", async () => {
      const getApiKey = vi.fn().mockResolvedValue("sk-tts");
      const { pickVoiceImport, commitVoiceImport } = createVoiceImportFlow({
        getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
        getApiKey,
        speakerSelection: fakeStore(),
        io: testIo,
        log: noopLog,
      });

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "My Voice");

      expect(upsertVoice.mock.calls[0][0]).toMatchObject({ getApiKey });
    });

    it("bumps the revision on top of whatever is already stored for that id, so a re-import invalidates other windows' filler cache", async () => {
      const { pickVoiceImport, commitVoiceImport, speakerSelection } =
        build("http://localhost:8091");
      speakerSelection.list.mockReturnValue([{ ...IMPORTED, revision: 3 }]);

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "myvoice");

      expect(speakerSelection.addUserOption).toHaveBeenCalledWith({
        ...IMPORTED,
        label: "myvoice",
        revision: 4,
        provider: "irodori",
      });
    });

    // upsertVoice is itself create-or-replace, so the flow has nothing to branch on — a flaked
    // list call (it resolves to null rather than throwing) can never skip the upload.
    it("never consults listVoices — a flaked list cannot skip the upload", async () => {
      listVoices.mockResolvedValue({ kind: "unreachable" }); // as if the server list call failed
      const { pickVoiceImport, commitVoiceImport } = build("http://localhost:8091");

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "My Voice");

      expect(listVoices).not.toHaveBeenCalled();
      expect(upsertVoice).toHaveBeenCalledOnce();
    });

    it("overwriting an existing name still uploads (no id-existence short circuit)", async () => {
      listVoices.mockResolvedValue({ kind: "ok", ids: ["myvoice"] }); // server already has it — an explicit overwrite
      const { pickVoiceImport, commitVoiceImport, speakerSelection } =
        build("http://localhost:8091");

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "myvoice");

      expect(upsertVoice).toHaveBeenCalledOnce();
      expect(speakerSelection.select).toHaveBeenCalledWith("myvoice");
    });

    it("cleans up the orphan copy and rethrows when the upload fails, leaving the store untouched", async () => {
      upsertVoice.mockRejectedValue(new Error("server down"));
      const { pickVoiceImport, commitVoiceImport, speakerSelection } =
        build("http://localhost:8091");

      const staged = (await pickVoiceImport())!.stagedId;
      await expect(commitVoiceImport(staged, "My Voice")).rejects.toThrow("server down");

      expect(removeUserVoice).toHaveBeenCalledWith(pickVoiceFile.mock.calls[0][0]);
      expect(speakerSelection.addUserOption).not.toHaveBeenCalled();
      expect(speakerSelection.select).not.toHaveBeenCalled();
    });

    it("keeps the stored voice's folder when a same-name re-import fails, removing only the staged copy", async () => {
      upsertVoice.mockRejectedValue(new Error("server down"));
      const { pickVoiceImport, commitVoiceImport } = build("http://localhost:8091", "irodori", [
        { ...IMPORTED, provider: "irodori" },
      ]);

      const staged = (await pickVoiceImport())!.stagedId;
      await expect(commitVoiceImport(staged, "myvoice")).rejects.toThrow("server down");

      expect(removeUserVoice).not.toHaveBeenCalledWith("myvoice");
      expect(removeUserVoice.mock.calls).toEqual([[pickVoiceFile.mock.calls[0][0]]]);
      expect(renameUserVoice).not.toHaveBeenCalled();
    });

    it("uploads under the name-derived id, then moves the staged clip over that id's folder", async () => {
      renameUserVoice.mockResolvedValue("asset://localhost/app-data/references/myvoice/moved.wav");
      const { pickVoiceImport, commitVoiceImport, speakerSelection } = build(
        "http://localhost:8091",
        "irodori",
      );

      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "myvoice");

      expect(upsertVoice.mock.calls[0][0]).toMatchObject({
        id: "myvoice",
        refUrl: `asset://localhost/app-data/references/${staged}/clip.wav`,
      });
      expect(removeUserVoice.mock.calls).toEqual([["myvoice"]]);
      expect(renameUserVoice).toHaveBeenCalledWith(staged, "myvoice");
      expect(removeUserVoice.mock.invocationCallOrder[0]).toBeLessThan(
        renameUserVoice.mock.invocationCallOrder[0],
      );
      expect(upsertVoice.mock.invocationCallOrder[0]).toBeLessThan(
        removeUserVoice.mock.invocationCallOrder[0],
      );
      expect(speakerSelection.addUserOption).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "myvoice",
          ref_url: "asset://localhost/app-data/references/myvoice/moved.wav",
          provider: "irodori",
        }),
      );
      expect(speakerSelection.select).toHaveBeenCalledWith("myvoice");
    });

    const refusalRows: Array<{
      what: string;
      baseUrl?: string;
      provider?: TtsProviderName;
      stored?: SpeakerOption[];
      voiceName: string;
      message: string;
    }> = [
      {
        what: "a blank name under a provider that keeps the caller's id",
        baseUrl: "http://localhost:8091",
        provider: "irodori",
        voiceName: "  ",
        message: "voice name required",
      },
      {
        what: "an unset tts_base_url",
        voiceName: "My Voice",
        message: "tts_base_url",
      },
      {
        what: "a provider that takes no uploaded voices",
        baseUrl: "https://api.openai.com",
        provider: "openai",
        voiceName: "My Voice",
        message: "openai",
      },
      {
        what: "an Irodori id another provider's voice holds",
        baseUrl: "http://localhost:8091",
        provider: "irodori",
        stored: [
          { id: "natsume", label: "natsume", ref_url: "", source: "user", provider: "fish" },
        ],
        voiceName: "natsume",
        message: "natsume",
      },
    ];
    it.each(refusalRows)("refuses the import and removes the staged copy: $what", async ({
      baseUrl,
      provider,
      stored,
      voiceName,
      message,
    }) => {
      const { pickVoiceImport, commitVoiceImport, speakerSelection } = build(
        baseUrl,
        provider,
        stored,
      );

      const staged = (await pickVoiceImport())!.stagedId;
      await expect(commitVoiceImport(staged, voiceName)).rejects.toThrow(message);

      expect(removeUserVoice).toHaveBeenCalledWith(staged);
      expect(speakerSelection.addUserOption).not.toHaveBeenCalled();
      expect(speakerSelection.select).not.toHaveBeenCalled();
    });

    // fakeStore() above doesn't exercise createSelectionStore's own notify logic, so it can't
    // catch a regression there — this uses the real store to pin the #506 scenario: re-importing
    // the voice that is already the active selection.
    it("notifies the real store's own subscribers when re-importing the id that is already active", async () => {
      const speakerSelection = createSpeakerSelection({ defaultValue: "" });
      speakerSelection.addUserOption({ ...IMPORTED, provider: "irodori" });
      speakerSelection.select(IMPORTED.id);
      const onChange = vi.fn();
      speakerSelection.subscribe(onChange);

      // Same name, same id, already active — select() alone is a no-op here (unchanged active id),
      // so addUserOption is the only thing that can wake other windows.
      const { pickVoiceImport, commitVoiceImport } = createVoiceImportFlow({
        getEndpoints: () => ({ tts_base_url: "http://localhost:8091" }),
        speakerSelection,
        io: testIo,
        log: noopLog,
      });
      const staged = (await pickVoiceImport())!.stagedId;
      await commitVoiceImport(staged, "myvoice");

      expect(onChange).toHaveBeenCalled();
    });
  });

  describe("registerCopiedVoice", () => {
    it("adds the registered voice without selecting it", async () => {
      renameUserVoice.mockResolvedValue("asset://localhost/app-data/references/moved/clip.wav");
      const { registerCopiedVoice, speakerSelection } = build("http://localhost:8091", "irodori");

      await expect(
        registerCopiedVoice({ ...IMPORTED, id: "import-9", label: "import-9" }, "myvoice"),
      ).resolves.toBe(voiceIdFromName("myvoice"));

      expect(speakerSelection.addUserOption).toHaveBeenCalledWith(
        expect.objectContaining({
          id: voiceIdFromName("myvoice"),
          label: "myvoice",
          provider: "irodori",
        }),
      );
      expect(speakerSelection.select).not.toHaveBeenCalled();
    });

    it("a taken label walks to a free name beside the existing voice", async () => {
      const taken: SpeakerOption = { ...IMPORTED, provider: "irodori" };
      renameUserVoice.mockResolvedValue("asset://localhost/app-data/references/moved/clip.wav");
      const { registerCopiedVoice, speakerSelection } = build("http://localhost:8091", "irodori", [
        taken,
      ]);

      await expect(
        registerCopiedVoice({ ...IMPORTED, id: "import-9", label: "import-9" }, "myvoice"),
      ).resolves.toBe(voiceIdFromName("myvoice 2"));

      expect(removeUserVoice).not.toHaveBeenCalledWith(taken.id);
      expect(speakerSelection.addUserOption).toHaveBeenCalledWith(
        expect.objectContaining({ id: voiceIdFromName("myvoice 2") }),
      );
      expect(speakerSelection.select).not.toHaveBeenCalled();
    });

    it("an id the TTS server already holds walks to a free name and leaves that server voice", async () => {
      listVoices.mockResolvedValue({ kind: "ok", ids: [voiceIdFromName("myvoice")] });
      renameUserVoice.mockResolvedValue("asset://localhost/app-data/references/moved/clip.wav");
      const { registerCopiedVoice } = build("http://localhost:8091", "irodori");

      await expect(
        registerCopiedVoice({ ...IMPORTED, id: "import-9", label: "import-9" }, "myvoice"),
      ).resolves.toBe(voiceIdFromName("myvoice 2"));

      expect(upsertVoice.mock.calls.map(([o]) => o.id)).toEqual([voiceIdFromName("myvoice 2")]);
    });

    it("a superseded registration removes the voice it uploaded from the first server", async () => {
      const { registerCopiedVoice, endpoints } = build("http://localhost:8091", "irodori");
      upsertVoice.mockImplementation(async () => {
        endpoints.tts_base_url = "http://localhost:9999";
        return undefined;
      });

      await expect(
        registerCopiedVoice({ ...IMPORTED, id: "import-9", label: "import-9" }, "myvoice"),
      ).rejects.toThrow("voice import superseded");

      expect(deleteVoice.mock.calls.map(([o]) => [o.baseUrl, o.id])).toEqual([
        ["http://localhost:8091", voiceIdFromName("myvoice")],
      ]);
    });

    it("a superseded registration throws and leaves no option", async () => {
      const { registerCopiedVoice, speakerSelection, endpoints } = build(
        "http://localhost:8091",
        "irodori",
      );
      upsertVoice.mockImplementation(async () => {
        endpoints.tts_provider = "fish";
        return undefined;
      });

      await expect(
        registerCopiedVoice({ ...IMPORTED, id: "import-9", label: "import-9" }, "myvoice"),
      ).rejects.toThrow("voice import superseded");

      expect(speakerSelection.addUserOption).not.toHaveBeenCalled();
      expect(speakerSelection.select).not.toHaveBeenCalled();
      expect(removeUserVoice).toHaveBeenCalledWith("import-9");
    });
  });
});
