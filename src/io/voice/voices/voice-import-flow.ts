/**
 * Bring-your-own-voice import flow, in two steps so a naming row can sit between them:
 * pickVoiceImport or dropVoiceImport stages the file's copy under a fresh staging id,
 * commitVoiceImport uploads the staged copy to the TTS server under the typed name and moves the
 * folder there.
 *
 * Both windows run this identically — the pet window and the settings window each call the
 * TTS server directly — so it lives here rather than being written twice.
 */

import { ttsProviderOf } from "../../../config/tts-provider";
import type { TtsProviderName } from "../../../contract";
import type { Logger } from "../../../logger";
import { removeOrphanImport } from "../../assets/user-asset-import";
import { selectFetch } from "../../http/select-fetch";
import { TTS_ADAPTERS } from "../tts-providers/tts-adapters";
import type { TtsProviderAdapter } from "../tts-providers/tts-provider-adapter";
import { nextRevision, type SpeakerOption, type UserSpeakerOption } from "./speaker-selection";
import type { UpsertVoiceOptions } from "./tts-voices";
import {
  pickVoiceFile,
  removeUserVoice as removeUserVoiceFile,
  renameUserVoice,
  takeDroppedVoiceFile,
} from "./voice-import";

/** The file operations and provider adapters the import flow composes; absent uses the real ones. */
export interface VoiceImportIo {
  pickVoiceFile: typeof pickVoiceFile;
  takeDroppedVoiceFile: typeof takeDroppedVoiceFile;
  removeUserVoice: typeof removeUserVoiceFile;
  renameUserVoice: typeof renameUserVoice;
  removeOrphanImport: typeof removeOrphanImport;
  adapters: typeof TTS_ADAPTERS;
  /** Environment fetch selection for voice requests; absent uses the shared selectFetch. */
  selectFetch?: typeof selectFetch;
}

const defaultIo: VoiceImportIo = {
  pickVoiceFile,
  takeDroppedVoiceFile,
  removeUserVoice: removeUserVoiceFile,
  renameUserVoice,
  removeOrphanImport,
  adapters: TTS_ADAPTERS,
};

export type VoiceImportDetails = Pick<UpsertVoiceOptions, "consent" | "refText">;

/** A staged-but-not-yet-named import: the naming row names the staged copy, Esc discards it. */
export interface PickedVoiceImport {
  stagedId: string;
  seedName: string;
  requiresConsentId: boolean;
  importIdFromName: (name: string) => string;
  isIdBlocked: (id: string) => boolean;
  discard: () => Promise<void>;
}

/** The slice of the speaker store the commit step writes to. */
interface SpeakerImportTarget {
  list: () => SpeakerOption[];
  /** Every provider's imported voices — an id another provider holds is not taken over. */
  listUser: () => SpeakerOption[];
  addUserOption: (option: UserSpeakerOption) => void;
  select: (id: string) => void;
}

export function createVoiceImportFlow(deps: {
  /** The endpoints fields the upload needs, or null when config is not loaded yet. */
  getEndpoints: () => { tts_base_url?: string; tts_provider?: TtsProviderName } | null;
  /** Resolves the TTS server key (Bearer). Omitted/empty → no auth header. */
  getApiKey?: () => Promise<string | undefined>;
  speakerSelection: SpeakerImportTarget;
  io?: VoiceImportIo;
  log: Logger;
}): {
  pickVoiceImport: () => Promise<PickedVoiceImport | null>;
  dropVoiceImport: () => Promise<PickedVoiceImport | null>;
  commitVoiceImport: (
    stagedId: string,
    name: string,
    details?: VoiceImportDetails,
  ) => Promise<void>;
  registerCopiedVoice: (copied: UserSpeakerOption, label: string) => Promise<string>;
} {
  const { getEndpoints, getApiKey, speakerSelection, log } = deps;
  const io = deps.io ?? defaultIo;
  const adapterMap = io.adapters;

  // Staged copies keyed by staging id, alive between the pick step and the commit step.
  const staged = new Map<
    string,
    { copy: UserSpeakerOption; baseUrl?: string; provider: TtsProviderName }
  >();

  const idHeldElsewhere = (id: string, provider: TtsProviderName, endpoint: string | undefined) =>
    speakerSelection
      .listUser()
      .some(
        (o) =>
          o.id.toLowerCase() === id.toLowerCase() &&
          (o.id !== id || o.provider !== provider || o.endpoint !== endpoint),
      );

  const stageImport = async (
    pick: (stagingId: string) => Promise<{ staged: UserSpeakerOption; seedName: string } | null>,
  ): Promise<PickedVoiceImport | null> => {
    const stagingId = `import-${crypto.randomUUID()}`;
    const eps = getEndpoints();
    const provider = ttsProviderOf(eps ?? {});
    const adapter = adapterMap[provider];
    const baseUrl = eps?.tts_base_url;
    const picked = await pick(stagingId);
    if (picked === null) return null; // cancelled at the OS picker
    staged.set(stagingId, { copy: picked.staged, provider, baseUrl });
    return {
      stagedId: stagingId,
      seedName: picked.seedName,
      requiresConsentId: adapter.requiresConsentId,
      importIdFromName: adapter.importIdFromName,
      isIdBlocked: (id) =>
        adapter.keepsVoiceId && idHeldElsewhere(id, provider, adapter.voiceIdEndpoint(baseUrl)),
      discard: () => {
        staged.delete(stagingId);
        return io.removeUserVoice(stagingId);
      },
    };
  };

  const pickVoiceImport = (): Promise<PickedVoiceImport | null> =>
    stageImport((stagingId) => io.pickVoiceFile(stagingId));

  const dropVoiceImport = (): Promise<PickedVoiceImport | null> =>
    stageImport((stagingId) => io.takeDroppedVoiceFile(stagingId));

  // Surfaces a cleanup failure as a warning rather than swallowing it.
  const cleanFolder = (folder: string): Promise<void> =>
    io.removeOrphanImport(folder, io.removeUserVoice, (e) =>
      log.warn("orphan_voice_cleanup_failed", { error: String(e) }),
    );

  // The upload → move → add core the naming row's commit and the preset-file import's
  // registration share. Resolves the provider, uploads the staged copy, moves its folder to
  // the target id (the name-derived id for a provider that keeps the caller's id, the id the
  // server assigns for any other), and adds the store entry — never selects. The target is
  // read before the first await, and a switch away from it at any later point leaves the
  // store alone, except for a stored voice whose folder the move already replaced. Every
  // failure — a pre-upload check or the upload itself — deletes the staged copy and rethrows
  // without touching the store or a stored voice's clip.
  const uploadStaged = async (
    copied: UserSpeakerOption,
    label: string,
    chooseId: (
      adapter: TtsProviderAdapter,
      provider: TtsProviderName,
      server: { baseUrl: string; fetch: typeof fetch | undefined },
    ) => string | undefined | Promise<string | undefined>,
    details?: VoiceImportDetails,
  ): Promise<
    | { kind: "added"; id: string }
    | {
        kind: "superseded";
        folder: string;
        option: UserSpeakerOption;
        provider: TtsProviderName;
        serverVoice: string | undefined;
        /** Deletes the voice this upload created on the server it went to. */
        removeUploaded: () => Promise<void>;
      }
  > => {
    let folder = copied.id;
    try {
      const eps = getEndpoints();
      if (!eps?.tts_base_url) throw new Error("voice import requires tts_base_url");
      const baseUrl = eps.tts_base_url;
      const provider = ttsProviderOf(eps);
      const adapter = adapterMap[provider];
      const upsert = adapter.upsertVoice;
      if (!upsert) throw new Error(`TTS provider "${provider}" takes no imported voices`);
      const superseded = (): boolean => {
        const live = getEndpoints();
        return !live || ttsProviderOf(live) !== provider || live.tts_base_url !== baseUrl;
      };
      const f = await (io.selectFetch ?? selectFetch)();
      const finalId = await chooseId(adapter, provider, { baseUrl, fetch: f });

      // A same-name re-import keeps the id but replaces the clip — bump the persisted revision so
      // the existing cross-window settings sync carries the change into other windows' filler cache key.
      let option: UserSpeakerOption = {
        ...copied,
        label,
        provider,
        endpoint: adapter.voiceIdEndpoint(baseUrl),
        // A consent-gated server may have lost a registration whose local revision still exists.
        revision: nextRevision(
          adapter.requiresConsentId ? speakerSelection.listUser() : speakerSelection.list(),
          finalId ?? copied.id,
        ),
      };
      // ref_url is an asset:// URL that reference-clip reads through the webview fetch.
      const serverVoice = await upsert({
        baseUrl,
        id: finalId ?? copied.id,
        name: label,
        refUrl: copied.ref_url,
        ...details,
        fetch: f,
        getApiKey,
        logger: log,
      });
      const target = finalId ?? serverVoice;
      if (target && target !== copied.id && !superseded()) {
        // The native rename refuses an existing destination, so a same-name voice's folder goes first.
        if (finalId) await io.removeUserVoice(finalId);
        option = { ...option, id: target, ref_url: await io.renameUserVoice(copied.id, target) };
        folder = target;
      }
      if (superseded()) {
        const uploaded = serverVoice ?? finalId ?? copied.id;
        const removeUploaded = async (): Promise<void> => {
          await adapter.removeVoice?.({ baseUrl, id: uploaded, fetch: f, getApiKey, logger: log });
        };
        return { kind: "superseded", folder, option, provider, serverVoice, removeUploaded };
      }
      speakerSelection.addUserOption(option);
      return { kind: "added", id: option.id };
    } catch (err) {
      await cleanFolder(folder);
      log.error("voice_import_failed", { error: String(err) });
      throw err;
    }
  };

  const commitVoiceImport = async (
    stagedId: string,
    name: string,
    details?: VoiceImportDetails,
  ): Promise<void> => {
    const entry = staged.get(stagedId);
    if (!entry) throw new Error("no staged voice");
    staged.delete(stagedId);
    const copied = entry.copy;
    const label = name.trim() || copied.id;
    const out = await uploadStaged(
      copied,
      label,
      (adapter, provider, server) => {
        if (entry.provider !== provider || entry.baseUrl !== server.baseUrl)
          throw new Error("Voice server changed during import");
        if (!adapter.keepsVoiceId) return undefined;
        if (!name.trim()) throw new Error("voice name required");
        const id = adapter.importIdFromName(name);
        const endpoint = adapter.voiceIdEndpoint(server.baseUrl);
        if (idHeldElsewhere(id, provider, endpoint)) {
          throw new Error(`voice id "${id}" belongs to another TTS provider`);
        }
        return id;
      },
      details,
    );
    if (out.kind === "superseded") {
      // A folder a stored voice already owns (a same-name Irodori re-import) holds that voice's
      // new clip, so its entry follows the clip; any other folder is an orphan.
      if (speakerSelection.listUser().some((o) => o.id === out.folder)) {
        speakerSelection.addUserOption(out.option);
      } else {
        await cleanFolder(out.folder);
      }
      log.warn("voice_import_superseded", {
        provider: out.provider,
        server_voice: out.serverVoice ?? null,
      });
      return;
    }
    speakerSelection.select(out.id);
  };

  // The preset-file import's commit: the same upload/move/add as the naming row's, but it
  // never selects and never replaces an existing voice — a name whose id is stored or already
  // on the server walks `label 2`, `label 3` until its id is free, and a provider switch
  // mid-upload throws after removing the staged copy and the uploaded server voice instead of
  // re-pointing a stored voice.
  const registerCopiedVoice = async (copied: UserSpeakerOption, label: string): Promise<string> => {
    const shown = label.trim() || copied.id;
    const out = await uploadStaged(copied, shown, async (adapter, _provider, server) => {
      if (!adapter.keepsVoiceId) return undefined;
      if (!shown) throw new Error("voice name required");
      const listed = await adapter.listVoices({ ...server, getApiKey, logger: log });
      if (listed.kind !== "ok") throw new Error(`voice list failed: ${listed.kind}`);
      const taken = new Set([
        ...listed.voices.map((v) => v.id),
        ...speakerSelection.listUser().map((o) => o.id),
      ]);
      let name = shown;
      for (let n = 2; taken.has(adapter.importIdFromName(name)); n++) name = `${shown} ${n}`;
      return adapter.importIdFromName(name);
    });
    if (out.kind === "superseded") {
      await cleanFolder(out.folder);
      await out
        .removeUploaded()
        .catch((e: unknown) => log.warn("superseded_voice_remove_failed", { error: String(e) }));
      log.warn("voice_import_superseded", {
        provider: out.provider,
        server_voice: out.serverVoice ?? null,
      });
      throw new Error("voice import superseded");
    }
    return out.id;
  };

  return { pickVoiceImport, dropVoiceImport, commitVoiceImport, registerCopiedVoice };
}
