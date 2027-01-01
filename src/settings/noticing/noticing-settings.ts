/** Noticing settings under yui.noticing: the switch, pause, conversation, provider, address and accepted key. */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";
import type { ExcludedAppsSettings } from "../playful/excluded-apps-settings";
import type { DecisionHealthSettingsStore } from "./decision-health-settings";
import {
  DECISION_PROVIDERS,
  type DecisionKeySettings,
  type DecisionProvider,
} from "./decision-key-settings";

export interface NoticingSettings {
  enabled: boolean;
  paused: boolean;
  /** The recent conversation goes to the decision model too. */
  sendConversation: boolean;
  /** A picture of the front window goes to the decision model and her agent. */
  sendWindowImage: boolean;
  provider: DecisionProvider;
  address: Record<DecisionProvider, string>;
  accepted: Record<DecisionProvider, boolean>;
  /** Remembering was turned on once: Settings shows its switch from then on, in place of the setup. */
  setUp?: true;
  /** The window-picture switch was turned on once. */
  windowImageSetUp?: true;
}

export type NoticingStorage = PersistedStorage<NoticingSettings>;

/** Four 5 s polls: a window has settled when app and title have not changed for 20 s. */
export const SETTLE_MS = 20_000;

export type WindowPictureState =
  | "unsupported"
  | "setup"
  | "off"
  | "blocked"
  | "paused"
  | "excluded"
  | "on";

/** Whether window pictures can be sent now, or the reason they cannot. */
export function windowPictureState(input: {
  sendWindowImage: boolean;
  windowImageSetUp?: boolean;
  supported: boolean;
  titlesReadable: boolean;
  paused?: boolean;
  excluded?: boolean;
}): WindowPictureState {
  if (!input.supported) return "unsupported";
  if (!input.sendWindowImage) return input.windowImageSetUp ? "off" : "setup";
  if (!input.titlesReadable) return "blocked";
  if (input.paused) return "paused";
  if (input.excluded) return "excluded";
  return "on";
}

/** Whether noticing is active: switched on, not paused, and the chosen provider's key accepted. */
export function isNoticingActive(
  settings: Pick<NoticingSettings, "enabled" | "paused" | "provider" | "accepted">,
): boolean {
  return settings.enabled && !settings.paused && settings.accepted[settings.provider];
}

/** Whether noticing is active and the window-picture switch is on. */
export function isWindowImageOn(
  settings: Pick<
    NoticingSettings,
    "enabled" | "paused" | "provider" | "accepted" | "sendWindowImage"
  >,
): boolean {
  return isNoticingActive(settings) && settings.sendWindowImage;
}

function defaults(): NoticingSettings {
  return {
    enabled: false,
    paused: false,
    sendConversation: false,
    sendWindowImage: false,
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
    sendConversation: s.sendConversation === true,
    sendWindowImage: s.sendWindowImage === true,
    provider: s.provider,
    address: { google: "", alibaba: "" },
    accepted: { google: false, alibaba: false },
    ...(s.enabled || s.setUp === true ? { setUp: true as const } : {}),
    ...(s.windowImageSetUp === true ? { windowImageSetUp: true as const } : {}),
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
  health?: Pick<DecisionHealthSettingsStore, "set">;
  storage?: NoticingStorage;
}) {
  const core = createPersistedStore<NoticingSettings>({
    storage: opts.storage,
    defaults: defaults(),
    parse,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone: (v) => structuredClone(v),
  });

  const forgetHealth = (): void => {
    opts.health?.set({ kind: "ok" });
  };

  return {
    get: core.get,
    setEnabled(enabled: boolean): void {
      if (typeof enabled !== "boolean") return;
      core.update((current) => {
        if (enabled && !current.accepted[current.provider]) return current;
        return {
          ...current,
          enabled,
          ...(enabled ? { paused: false, setUp: true as const } : {}),
        };
      });
    },
    setPaused(paused: boolean): void {
      if (typeof paused !== "boolean") return;
      core.update((current) => ({ ...current, paused }));
    },
    setSendConversation(sendConversation: boolean): void {
      if (typeof sendConversation !== "boolean") return;
      core.update((current) => ({ ...current, sendConversation }));
    },
    setSendWindowImage(sendWindowImage: boolean): void {
      if (typeof sendWindowImage !== "boolean") return;
      core.update((current) => ({
        ...current,
        sendWindowImage,
        ...(sendWindowImage ? { windowImageSetUp: true as const } : {}),
      }));
    },
    setProvider(provider: DecisionProvider): void {
      if (!isProvider(provider)) return;
      if (core.get().provider === provider) return;
      core.update((current) => ({ ...current, provider }));
      forgetHealth();
    },
    setKey(provider: DecisionProvider, key: string): void {
      if (!isProvider(provider) || typeof key !== "string") return;
      opts.keys[provider].setApiKey(key);
      core.update((current) => ({
        ...current,
        accepted: { ...current.accepted, [provider]: false },
      }));
      forgetHealth();
    },
    setAddress(provider: DecisionProvider, address: string): void {
      if (!isProvider(provider) || typeof address !== "string") return;
      const value = address.trim();
      if (core.get().address[provider] === value) return;
      core.update((current) => ({
        ...current,
        address: { ...current.address, [provider]: value },
        accepted: { ...current.accepted, [provider]: false },
      }));
      forgetHealth();
    },
    hidesApp(excludedApps: Pick<ExcludedAppsSettings, "includes">, app?: string): boolean {
      return core.get().enabled && excludedApps.includes(app);
    },
    setAccepted(provider: DecisionProvider, accepted: boolean): void {
      if (!isProvider(provider) || typeof accepted !== "boolean") return;
      core.update((current) => {
        if (current.accepted[provider] === accepted) return current;
        return { ...current, accepted: { ...current.accepted, [provider]: accepted } };
      });
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type NoticingSettingsStore = ReturnType<typeof createNoticingSettings>;

/** localStorage adapter for the device-wide noticing settings. */
export function localStorageNoticingStorage(key = "yui.noticing"): NoticingStorage {
  return localStorageStore<NoticingSettings>(key);
}
