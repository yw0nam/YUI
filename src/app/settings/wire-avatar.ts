/** VRM and speaker selection stores, their swap/import flows, and the effective endpoints derived from overrides. */

import { resolveAssetUrl, resolveUserFileSrc } from "../../config/asset-url";
import type { AppConfig } from "../../config/load";
import type { ConfigStore } from "../../config/store";
import { ttsProviderOf } from "../../config/tts-provider";
import type { Closeness, EndpointsConfig, TtsProviderName } from "../../contract";
import { removeOrphanImport } from "../../io/assets/user-asset-import";
import { importVrmFromFile, removeUserVrm } from "../../io/assets/vrm-import";
import {
  createVrmSelection,
  localStorageUserVrmStorage,
  localStorageVrmStorage,
} from "../../io/assets/vrm-selection";
import type { ServerCheck } from "../../io/chat/models/server-check";
import { selectFetch } from "../../io/chat/stream/chat-client";
import { TTS_ADAPTERS, ttsAdapterOf } from "../../io/voice/tts-providers/tts-adapters";
import type { TtsProviderAdapter } from "../../io/voice/tts-providers/tts-provider-adapter";
import {
  createSpeakerSelection,
  localStorageSpeakerEndpointStorage,
  localStorageSpeakerStorage,
  localStorageUserSpeakerStorage,
  nextRevision,
  type SpeakerOption,
  type UserSpeakerOption,
} from "../../io/voice/voices/speaker-selection";
import { createTtsServerCheck } from "../../io/voice/voices/tts-server-check";
import { migrateUserVoiceIds } from "../../io/voice/voices/voice-id-migration";
import {
  removeUserVoice as removeUserVoiceFile,
  renameUserVoice,
} from "../../io/voice/voices/voice-import";
import {
  createVoiceImportFlow,
  type PickedVoiceImport,
  type VoiceImportDetails,
} from "../../io/voice/voices/voice-import-flow";
import {
  createVoiceListRefresh,
  type VoiceListOutcome,
  wireVoiceListAutoRefresh,
} from "../../io/voice/voices/voice-list-refresh";
import type { Logger } from "../../logger";
import type { Renderer, VrmLoadResult } from "../../renderer";
import { enabledIdleVariants } from "../../settings/avatar/idle-motion-settings";
import { type EndpointOverrides, mergeEndpoints } from "../../settings/backend/endpoints-settings";
import {
  mergeSttServer,
  type SttServerOverrides,
} from "../../settings/backend/stt-server-settings";
import type { ActiveMoodReader } from "../../settings/mood/active-mood";
import { watchMoodFloor } from "../../settings/mood/mood-floor";
import type { ActiveMood } from "../../settings/mood/mood-store";
import type { SettingsStores } from "../../settings/settings-stores";

export function wireVrmSelection(deps: {
  renderer: Renderer;
  log: Logger;
  broadcastSettings: () => void;
}): {
  vrmSelection: ReturnType<typeof createVrmSelection>;
  loadVrmSerialized: (url: string) => Promise<VrmLoadResult>;
  swapVrm: (option: { id: string; url: string }) => Promise<void>;
  importVrm: () => Promise<void>;
} {
  const { renderer, log, broadcastSettings } = deps;
  // VRM selection store + swap. The pet window is renderer-backed: commit the store
  // only after loadVRM succeeds. Starts with a fallback default since config is not
  // loaded yet — the panel is needed early. After config loads, setManifest injects
  // the real available[] (see the boot sequence below).
  const vrmSelection = createVrmSelection({
    defaultValue: "/vrms/AvatarSample_A.vrm",
    storage: localStorageVrmStorage(),
    userStorage: localStorageUserVrmStorage(),
  });
  // Single serial swap path: user swap, boot, config hot-reload, and cross-window all
  // pass through this chain. loadVRM is not re-entrant safe, so serialize it while
  // still propagating failures to the caller.
  let vrmSwap: Promise<unknown> = Promise.resolve();
  function loadVrmSerialized(url: string): Promise<VrmLoadResult> {
    // Resolve the logical path (/vrms/*.vrm) to a runtime URL — dev passthrough, Tauri bundled-resource absolute URL.
    const next = vrmSwap.then(async () => renderer.loadVRM(await resolveAssetUrl(url)));
    vrmSwap = next.catch(() => {}); // keep the chain alive even on failure,
    return next; // but propagate the reject only to this caller.
  }
  // Commit the store only on load success. On failure the await throws → store not committed (UI shows error + auto-recovers).
  const swapVrm = async (option: { id: string; url: string }): Promise<void> => {
    await loadVrmSerialized(option.url);
    vrmSelection.select(option.id);
  };
  // BYO-VRM import: pick file → copy → load → (label from meta name if present) → add option + select.
  // Cancel (null) is silently ignored. On load failure, delete the orphan file and throw without
  // adding the option (prior selection/renderer stay as-is — no recovery needed since the load
  // fails before currentVrm is replaced).
  const importVrm = async (): Promise<void> => {
    const option = await importVrmFromFile(vrmSelection);
    if (option === null) return; // cancel
    let metaName: string | null;
    try {
      const src = await resolveUserFileSrc(option.url);
      ({ metaName } = await loadVrmSerialized(src));
    } catch (err) {
      // Remove the orphan copy — don't swallow a failure, surface it as a warning (the original error is still thrown).
      await removeOrphanImport(option.id, removeUserVrm, (e) =>
        log.warn("orphan_vrm_cleanup_failed", { error: String(e) }),
      );
      log.error("imported_vrm_load_failed", { error: String(err) });
      throw err;
    }
    const labelled = metaName ? { ...option, label: metaName } : option;
    vrmSelection.addUserOption(labelled);
    vrmSelection.select(labelled.id);
  };
  // Announce cross-window so the VRM picked in this window reflects in the settings-window UI (loop guard lives in broadcastSettings).
  vrmSelection.subscribe(broadcastSettings);
  return { vrmSelection, loadVrmSerialized, swapVrm, importVrm };
}

/**
 * Effective endpoints for a window whose config load is best-effort: user overrides layered on the
 * bundled config, or null while the config has not loaded. Both sides are read per call, so a live
 * override edit takes effect without rewiring. Network consumers read through this — a URL set only
 * as an override still has to reach them.
 */
export function createEffectiveEndpoints(deps: {
  getBundled: () => EndpointsConfig | null;
  getOverrides: () => EndpointOverrides;
  getSttServer: () => SttServerOverrides;
}): () => EndpointsConfig | null {
  return () => {
    const bundled = deps.getBundled();
    return bundled
      ? mergeSttServer(mergeEndpoints(bundled, deps.getOverrides()), deps.getSttServer())
      : null;
  };
}

export function wireSpeakerSelection(deps: {
  /** Effective endpoints, or null while a best-effort config load has not finished. */
  getEndpoints: () => {
    tts_base_url?: string;
    tts_speaker?: string;
    tts_provider?: TtsProviderName;
  } | null;
  /** Resolves the TTS server key (Bearer). Omitted/empty → no auth header. */
  getApiKey?: () => Promise<string | undefined>;
  log: Logger;
  broadcastSettings: () => void;
}): {
  speakerSelection: ReturnType<typeof createSpeakerSelection>;
  swapSpeaker: (option: SpeakerOption) => Promise<void>;
  refreshSpeaker: (option: SpeakerOption) => Promise<void>;
  /** Pick step: stages the picked file's copy, returns its staging id + a seed name for the naming row (null on cancel). */
  pickVoiceImport: () => Promise<PickedVoiceImport | null>;
  /** Drop step: stages the dropped file's copy, returns its staging id + a seed name for the naming row. */
  dropVoiceImport: () => Promise<PickedVoiceImport | null>;
  /** Commit step: uploads the staged copy under `name` (overwrite-aware) → add option + select. */
  commitVoiceImport: (
    stagedId: string,
    name: string,
    details?: VoiceImportDetails,
  ) => Promise<void>;
  /** Preset-file import: uploads an already-staged copy under `label` without replacing or selecting. */
  registerCopiedVoice: (copied: UserSpeakerOption, label: string) => Promise<string>;
  removeVoice: (id: string) => Promise<void>;
  refreshVoiceList: () => Promise<VoiceListOutcome>;
  /** Whether the TTS server answers; null when there is no TTS URL or a newer refresh took the answer. */
  checkTtsServer: () => Promise<ServerCheck | null>;
  /** Whether the current TTS provider takes imported voices — import and delete. */
  canManageVoices: () => boolean;
  /** Whether the current TTS provider can take a clip again under the voice's own id. */
  canReuploadVoices: () => boolean;
  /** Whether the current provider takes a pasted voice id at this URL — the panel shows a paste-id field. */
  canPasteVoiceId: () => boolean;
  /** Moves imported voices whose id the TTS server rejects to an ASCII id. */
  migrateVoiceIds: () => Promise<void>;
} {
  const { getEndpoints, getApiKey, log, broadcastSettings } = deps;
  // Speaker selection store. Starts with an empty fallback since config is not loaded yet —
  // the panel is needed early. After config loads, refreshVoiceList injects the server-reported
  // voice list and default.
  const speakerSelection = createSpeakerSelection({
    defaultValue: "",
    storage: localStorageSpeakerStorage(),
    userStorage: localStorageUserSpeakerStorage(),
    endpointStorage: localStorageSpeakerEndpointStorage(),
  });
  // Voices are server-side persistent, so picking one is a store commit and nothing else.
  const swapSpeaker = async (option: SpeakerOption): Promise<void> => {
    speakerSelection.pin(option.id);
  };
  // The live server and its provider's voice operations, or a throw naming what is missing.
  const voiceServer = <Op>(
    action: string,
    pick: (adapter: TtsProviderAdapter) => Op | undefined,
  ) => {
    const eps = getEndpoints();
    if (!eps?.tts_base_url) throw new Error(`voice ${action} requires tts_base_url`);
    const provider = ttsProviderOf(eps);
    const adapter = TTS_ADAPTERS[provider];
    const op = pick(adapter);
    if (!op) throw new Error(`TTS provider "${provider}" has no voice ${action}`);
    return { baseUrl: eps.tts_base_url, provider, op };
  };
  const liveAdapter = (): TtsProviderAdapter | undefined => {
    const eps = getEndpoints();
    return eps ? ttsAdapterOf(eps) : undefined;
  };
  const canManageVoices = (): boolean => Boolean(liveAdapter()?.upsertVoice);
  const canReuploadVoices = (): boolean => Boolean(liveAdapter()?.canReuploadVoice);
  const canPasteVoiceId = (): boolean => {
    const eps = getEndpoints();
    return eps ? ttsAdapterOf(eps).takesPastedVoiceId(eps.tts_base_url) : false;
  };
  // Re-upload the reference clip — server-side force-refresh only, does not change the selection.
  const refreshSpeaker = async (option: SpeakerOption): Promise<void> => {
    const {
      baseUrl,
      provider,
      op: upsert,
    } = voiceServer("refresh", (a) => (a.canReuploadVoice ? a.upsertVoice : undefined));
    const f = await selectFetch();
    await upsert({
      baseUrl,
      id: option.id,
      refUrl: option.ref_url,
      fetch: f,
      getApiKey,
      logger: log,
    });
    const live = getEndpoints();
    if (!live || ttsProviderOf(live) !== provider || live.tts_base_url !== baseUrl) {
      log.warn("voice_refresh_superseded", { provider, id: option.id });
      return;
    }
    // The clip behind an unchanged id was replaced — bump the persisted revision so every
    // window's filler cache key moves with it.
    speakerSelection.addUserOption({
      ...option,
      source: "user",
      revision: nextRevision(speakerSelection.list(), option.id),
    });
  };
  const { pickVoiceImport, dropVoiceImport, commitVoiceImport, registerCopiedVoice } =
    createVoiceImportFlow({
      getEndpoints,
      getApiKey,
      speakerSelection: {
        ...speakerSelection,
        select: speakerSelection.pin,
        addUserOption: (option) => {
          speakerSelection.removeBundledOption(option.id);
          speakerSelection.addUserOption(option);
        },
      },
      log,
    });
  // Deletes the server-side voice; a user-imported one also drops its local clip. A user voice with
  // no clip is a pasted library id the account does not own, so it only leaves the local list.
  const removeVoice = async (id: string): Promise<void> => {
    const option = speakerSelection.list().find((o) => o.id === id);
    if (option?.source === "user" && option.ref_url === "") return;
    const { baseUrl, op: remove } = voiceServer("delete", (a) => a.removeVoice);
    const f = await selectFetch();
    await remove({ baseUrl, id, fetch: f, getApiKey, logger: log });
    if (option?.source === "user") await removeUserVoiceFile(id);
  };
  // Announce cross-window so the speaker picked in this window reflects in the settings-window UI.
  speakerSelection.subscribe(broadcastSettings);
  // A fresh server with no voices yields a genuinely empty available[] — expected, not an error
  // (selection-store then has nothing to select).
  const refreshVoiceList = createVoiceListRefresh({
    getEndpoints,
    getApiKey,
    speakerSelection,
    reuploadUserVoice: refreshSpeaker,
    log,
  });
  const checkTtsServer = createTtsServerCheck({
    getEndpoints,
    getApiKey: async () => getApiKey?.(),
    refreshVoiceList,
  });
  return {
    speakerSelection,
    swapSpeaker,
    refreshSpeaker,
    pickVoiceImport,
    dropVoiceImport,
    commitVoiceImport,
    registerCopiedVoice,
    removeVoice,
    refreshVoiceList,
    checkTtsServer,
    canManageVoices,
    canReuploadVoices,
    canPasteVoiceId,
    migrateVoiceIds: () =>
      migrateUserVoiceIds({
        speakerSelection,
        renameUserVoice,
        removeUserVoice: removeUserVoiceFile,
        log,
      }),
  };
}

/**
 * VRM and speaker selection with their teardowns, and the voice-list refresh on endpoint-override
 * and config-file edits and on a TTS key change.
 */
export function wireAvatarSelection(deps: {
  renderer: Renderer;
  getEndpoints: () => EndpointsConfig;
  getTtsKey: () => Promise<string | undefined>;
  endpointsSettings: Pick<SettingsStores["endpointsSettings"], "subscribe">;
  ttsKeySettings: Pick<SettingsStores["ttsKeySettings"], "subscribe">;
  config: Pick<ConfigStore, "subscribe">;
  log: Logger;
  broadcastSettings: () => void;
  register: (dispose: () => void) => void;
}): {
  vrm: ReturnType<typeof wireVrmSelection>;
  speaker: ReturnType<typeof wireSpeakerSelection>;
} {
  const { renderer, getEndpoints, log, broadcastSettings, register } = deps;
  const vrm = wireVrmSelection({ renderer, log, broadcastSettings });
  register(() => vrm.vrmSelection.dispose());
  const speaker = wireSpeakerSelection({
    getEndpoints,
    getApiKey: deps.getTtsKey,
    log,
    broadcastSettings,
  });
  register(() => speaker.speakerSelection.dispose());
  // Both the panel's override commits and config-file edits; only a TTS field change refetches.
  register(
    wireVoiceListAutoRefresh({
      subscribe: (cb) => {
        const unsubscribeOverrides = deps.endpointsSettings.subscribe(cb);
        const unsubscribeConfig = deps.config.subscribe(() => cb());
        return () => {
          unsubscribeOverrides();
          unsubscribeConfig();
        };
      },
      subscribeKey: deps.ttsKeySettings.subscribe,
      getEndpoints,
      refresh: speaker.refreshVoiceList,
    }),
  );
  return { vrm, speaker };
}

export function applyAvatarConfig(deps: {
  cfg: AppConfig;
  getConfig: () => AppConfig;
  renderer: Renderer;
  idleMotionSettings: Pick<SettingsStores["idleMotionSettings"], "get" | "subscribe">;
  getCloseness: () => Closeness;
  subscribeCloseness: (cb: () => void) => () => void;
  mood: ActiveMoodReader;
  vrmSelection: Pick<ReturnType<typeof createVrmSelection>, "setManifest">;
  register: (teardown: () => void) => void;
}): void {
  const {
    cfg,
    getConfig,
    renderer,
    idleMotionSettings,
    getCloseness,
    subscribeCloseness,
    mood,
    vrmSelection,
    register,
  } = deps;
  renderer.setEmotionRegistry(cfg.emotionRegistry);
  renderer.setFaceHoldMs(cfg.avatar.tap.touch_emotion_hold_ms);
  // Applied before the registry so the first baseline play honors the pool, then on every change.
  const applyIdleVariants = (reading: ActiveMood | null): void => {
    const pool = getConfig().motions.idle;
    if (pool) {
      renderer.setIdleVariants(
        enabledIdleVariants(
          pool,
          idleMotionSettings.get(),
          getCloseness(),
          reading?.emotion_id ?? null,
        ),
      );
    }
  };
  register(watchMoodFloor({ mood, onReading: applyIdleVariants }).dispose);
  const reapply = (): void => applyIdleVariants(mood.read(Date.now()));
  register(idleMotionSettings.subscribe(reapply));
  register(subscribeCloseness(reapply));
  renderer.setMotionRegistry(cfg.motions);
  renderer.setFraming(cfg.avatar.framing);
  renderer.setGaze(cfg.avatar.gaze);
  renderer.setHitTestThreshold(cfg.avatar.hit_test.alpha_threshold);
  vrmSelection.setManifest({
    available: cfg.avatar.available,
    defaultValue: cfg.avatar.vrm_url,
  });
}
