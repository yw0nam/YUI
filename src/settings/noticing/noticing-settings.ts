/** Noticing settings under yui.noticing: the switch, pause, conversation, provider, address and accepted key. */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";
import {
  DECISION_PROVIDERS,
  type DecisionKeySettings,
  type DecisionProvider,
} from "./decision-key-settings";

export interface NoticingSettings {
  enabled: boolean;
  paused: boolean;
  sendConversation: boolean;
  provider: DecisionProvider;
  address: Record<DecisionProvider, string>;
  accepted: Record<DecisionProvider, boolean>;
}

export type NoticingStorage = PersistedStorage<NoticingSettings>;

function defaults(): NoticingSettings {
  return {
    enabled: false,
    paused: false,
    sendConversation: false,
    provider: "google",
    address: { google: "", alibaba: "" },
    accepted: { google: false, alibaba: false },
  };
}

function isProvider(v: unknown): v is DecisionProvider {
  return typeof v === "string" && (DECISION_PROVIDERS as readonly string[]).includes(v);
}

function parse(v: unknown): NoticingSettings | null {
  if (!isPlainObject(v)) return null;
  const s = v as Record<string, unknown>;
  if (
    typeof s.enabled !== "boolean" ||
    typeof s.paused !== "boolean" ||
    typeof s.sendConversation !== "boolean" ||
    !isProvider(s.provider) ||
    !isPlainObject(s.address) ||
    !isPlainObject(s.accepted)
  ) {
    return null;
  }
  const address = s.address as Record<string, unknown>;
  const accepted = s.accepted as Record<string, unknown>;
  const out: NoticingSettings = {
    enabled: s.enabled,
    paused: s.paused,
    sendConversation: s.sendConversation,
    provider: s.provider,
    address: { google: "", alibaba: "" },
    accepted: { google: false, alibaba: false },
  };
  for (const provider of DECISION_PROVIDERS) {
    if (typeof address[provider] !== "string" || typeof accepted[provider] !== "boolean")
      return null;
    out.address[provider] = address[provider] as string;
    out.accepted[provider] = accepted[provider] as boolean;
  }
  return out;
}

export function createNoticingSettings(opts: {
  keys: DecisionKeySettings;
  storage?: NoticingStorage;
}) {
  const core = createPersistedStore<NoticingSettings>({
    storage: opts.storage,
    defaults: defaults(),
    parse,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone: (v) => structuredClone(v),
  });

  const keyOf = (provider: DecisionProvider): string => opts.keys[provider].get().apiKey;
  const seen: Record<DecisionProvider, string> = {
    google: keyOf("google"),
    alibaba: keyOf("alibaba"),
  };
  const unsubscribe = opts.keys.subscribe(() => {
    const current = core.current();
    let accepted: Record<DecisionProvider, boolean> | null = null;
    for (const provider of DECISION_PROVIDERS) {
      const next = keyOf(provider);
      if (next === seen[provider]) continue;
      seen[provider] = next;
      if (current.accepted[provider]) {
        accepted ??= { ...current.accepted };
        accepted[provider] = false;
      }
    }
    if (accepted) core.commit({ ...current, accepted });
  });

  const commit = (patch: Partial<NoticingSettings>): void => {
    core.commit({ ...core.current(), ...patch });
  };

  return {
    get: core.get,
    setEnabled(enabled: boolean): void {
      if (typeof enabled !== "boolean") return;
      const current = core.current();
      if (enabled && !current.accepted[current.provider]) return;
      core.commit({ ...current, enabled });
    },
    setPaused(paused: boolean): void {
      if (typeof paused !== "boolean") return;
      commit({ paused });
    },
    setSendConversation(sendConversation: boolean): void {
      if (typeof sendConversation !== "boolean") return;
      commit({ sendConversation });
    },
    setProvider(provider: DecisionProvider): void {
      if (!isProvider(provider)) return;
      commit({ provider });
    },
    setAddress(provider: DecisionProvider, address: string): void {
      if (!isProvider(provider) || typeof address !== "string") return;
      const value = address.trim();
      const current = core.current();
      if (current.address[provider] === value) return;
      core.commit({
        ...current,
        address: { ...current.address, [provider]: value },
        accepted: { ...current.accepted, [provider]: false },
      });
    },
    setAccepted(provider: DecisionProvider, accepted: boolean): void {
      if (!isProvider(provider) || typeof accepted !== "boolean") return;
      const current = core.current();
      if (current.accepted[provider] === accepted) return;
      core.commit({ ...current, accepted: { ...current.accepted, [provider]: accepted } });
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose(): void {
      unsubscribe();
      core.dispose();
    },
  };
}

export type NoticingSettingsStore = ReturnType<typeof createNoticingSettings>;

/** localStorage adapter for the device-wide noticing settings. */
export function localStorageNoticingStorage(key = "yui.noticing"): NoticingStorage {
  return localStorageStore<NoticingSettings>(key);
}
