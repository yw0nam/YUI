/**
 * Reactive store that owns the currently active TTS speaker.
 * The selection is resolved and persisted by SpeakerOption.id (the server-side voice id).
 * It does not talk to the TTS server — it only holds the selection state, persists it,
 * and resolves the active option.
 */

import { TTS_PROVIDERS, ttsProviderOf } from "../../../config/tts-provider";
import type { TtsProviderName } from "../../../contract";
import { localStorageStore } from "../../../settings/persisted-store";
import { isSafeSanitizedId } from "../../assets/safe-id";
import {
  createSelectionStore,
  localStorageOverrideStorage,
  localStorageUserOptionStorage,
  type SelectionOverrideStorage,
  type UserOptionEntryStorage,
  type UserOptionStorage,
} from "../../assets/selection-store";
import type { ManualVoiceScope } from "../tts-providers/tts-provider-adapter";

/** A speaker entry — id/ref_url as returned by the TTS server's voice list or a user import. */
export interface SpeakerOption {
  id: string;
  label?: string;
  ref_url: string;
  source?: "bundled" | "user";
  /** Times this id's clip has been replaced by a same-name re-import — carried by the settings
   *  sync so other windows' filler cache invalidates. Absent for bundled/never-reimported voices. */
  revision?: number;
  /** The TTS provider a user voice belongs to; only the active provider's user voices are listed. */
  provider?: TtsProviderName;
}

/** A voice the user imported: a clip copied into app data, never a server's own voice. */
export type UserSpeakerOption = SpeakerOption & { source: "user" };

/**
 * Next revision for `id`: one past the stored one, 1 for an id the list doesn't carry yet.
 * A same-name re-import replaces the clip behind an unchanged id, and the bump is what
 * carries that through the settings sync into every window's filler cache key.
 */
export function nextRevision(options: SpeakerOption[], id: string): number {
  return (options.find((o) => o.id === id)?.revision ?? 0) + 1;
}

/** The override is the stored id string, or null (no override). */
type SpeakerSelectionStorage = SelectionOverrideStorage;

/** Persistence adapter for the list of imported source:"user" options. */
type UserSpeakerStorage = UserOptionStorage<SpeakerOption>;

/** Synthesizes a single defaultValue speaker as one manifest entry. ref_url may be empty (no clip). */
function synthesizeOption(defaultValue: string): SpeakerOption {
  return { id: defaultValue, label: defaultValue, ref_url: "" };
}

/** Coerces one imported option into a safe source:"user" SpeakerOption (null if incomplete).
 *  ref_url may be empty — a pasted library voice id carries no local clip. A stored voice with no
 *  provider belongs to the default provider. */
function coerceUserSpeaker(v: unknown): SpeakerOption | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || !isSafeSanitizedId(o.id)) return null;
  const refUrl = typeof o.ref_url === "string" ? o.ref_url : "";
  const label = typeof o.label === "string" && o.label.length > 0 ? o.label : o.id;
  const revision = typeof o.revision === "number" ? o.revision : undefined;
  const provider = (TTS_PROVIDERS as readonly unknown[]).includes(o.provider)
    ? (o.provider as TtsProviderName)
    : ttsProviderOf({});
  return { id: o.id, label, ref_url: refUrl, source: "user", revision, provider };
}

function coerceManualSpeaker(v: unknown): SpeakerOption | null {
  if (typeof v !== "object" || v === null) return null;
  const { id, label } = v as Record<string, unknown>;
  if (typeof id !== "string" || !id.trim()) return null;
  return {
    id,
    label: typeof label === "string" && label.length > 0 ? label : id,
    ref_url: "",
    source: "user",
    provider: "openai",
  };
}

function manualVoiceStorage(url: string): UserOptionEntryStorage<SpeakerOption> {
  const prefix = `yui.speaker.user.openai:${JSON.stringify(url)}:`;
  return {
    load() {
      const kv = globalThis.localStorage;
      const options: SpeakerOption[] = [];
      for (let i = 0; kv && i < kv.length; i++) {
        const key = kv.key(i);
        if (!key?.startsWith(prefix)) continue;
        const label = kv.getItem(key);
        if (label === null) continue;
        const option = coerceManualSpeaker({ id: key.slice(prefix.length), label });
        if (option) options.push(option);
      }
      return options;
    },
    saveOption(option) {
      try {
        globalThis.localStorage?.setItem(prefix + option.id, option.label ?? option.id);
      } catch {
        // No-op when localStorage is unavailable.
      }
    },
    removeOption(id) {
      try {
        globalThis.localStorage?.removeItem(prefix + id);
      } catch {
        // No-op when localStorage is unavailable.
      }
    },
  };
}

export function createSpeakerSelection(opts: {
  available?: SpeakerOption[];
  defaultValue: string;
  storage?: SpeakerSelectionStorage;
  userStorage?: UserSpeakerStorage;
}) {
  const common = {
    synthesize: synthesizeOption,
    isDefault: (o: SpeakerOption, id: string) => o.id === id,
    ownerKey: "provider",
  } as const;
  // Provider lists and clip imports stay in the shared store across URL changes.
  const shared = createSelectionStore<SpeakerOption>({
    ...common,
    available: opts.available,
    defaultValue: opts.defaultValue,
    storage: opts.storage,
    userStorage: opts.userStorage,
    coerceUser: coerceUserSpeaker,
    // The live provider takes over once the voice list refresh reads the endpoints.
    owner: ttsProviderOf({}),
  });
  const manualSelections = localStorageStore<Record<string, string | null>>("yui.speaker.openai");
  let manualUrl: string | undefined;
  let initialized = false;
  let active = shared;
  const subscribers = new Set<(option: SpeakerOption) => void>();
  const notify = (option: SpeakerOption): void => {
    for (const cb of subscribers) cb(option);
  };
  let unsubscribe = active.subscribe(notify);

  function addManualVoiceId(id: string): boolean {
    if (!manualUrl || !id) return false;
    if (!active.list().some((option) => option.id === id)) {
      active.addUserOption({ id, label: id, ref_url: "", source: "user" });
    }
    active.pin(id);
    return true;
  }

  return {
    list: () => active.list(),
    listUser: shared.listUser,
    getActive: () => active.getActive(),
    getActiveId: () => active.getActiveId(),
    select: (id: string) => active.select(id),
    pin: (id: string) => active.pin(id),
    addUserOption: shared.addUserOption,
    removeUserOption: shared.removeUserOption,
    removeBundledOption: shared.removeBundledOption,
    renameUserOption: (id: string, label: string) => active.renameUserOption(id, label),
    setManifest: shared.setManifest,
    reloadFromStorage(): void {
      shared.reloadFromStorage();
      if (active !== shared) active.reloadFromStorage();
    },
    subscribe(cb: (option: SpeakerOption) => void): () => void {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    dispose(): void {
      unsubscribe();
      subscribers.clear();
    },
    setOwner(provider: TtsProviderName, scope?: ManualVoiceScope, configuredVoice?: string): void {
      const initialize = !initialized && manualSelections.load() === null;
      initialized = true;
      const url = scope?.url;
      if (url === manualUrl) {
        if (initialize) manualSelections.save({});
        active.setOwner(provider);
        return;
      }
      manualUrl = url;
      unsubscribe();
      active = url
        ? createSelectionStore<SpeakerOption>({
            ...common,
            defaultValue: "",
            owner: provider,
            coerceUser: coerceManualSpeaker,
            storage: {
              load: () => manualSelections.load()?.[url] ?? null,
              save: (id) => manualSelections.save({ ...manualSelections.load(), [url]: id }),
            },
            userStorage: manualVoiceStorage(url),
          })
        : shared;
      active.setOwner(provider);
      // Only the endpoint configured when the preset first opens can inherit its old voice.
      if (initialize && scope) {
        addManualVoiceId(scope.legacyVoiceId(opts.storage?.load() ?? null, configuredVoice));
      }
      unsubscribe = active.subscribe(notify);
      notify(active.getActive());
    },
    addManualVoiceId,
  };
}

/** localStorage-backed SpeakerSelectionStorage adapter. Gracefully ignored where localStorage is unavailable. */
export function localStorageSpeakerStorage(key = "yui.speaker"): SpeakerSelectionStorage {
  return localStorageOverrideStorage(key);
}

/** localStorage-backed UserSpeakerStorage adapter (imported-option list JSON). Incomplete/corrupt entries are dropped. */
export function localStorageUserSpeakerStorage(key = "yui.speaker.user"): UserSpeakerStorage {
  return localStorageUserOptionStorage(key, coerceUserSpeaker);
}
