/**
 * Reactive settings store for the STT server (address, model, language): one setting for every
 * character, like the STT key. An empty value ("") means "no override" — the bundled config applies.
 */

import type { EndpointsConfig } from "../../contract";
import {
  createOverrideRecordSettings,
  localStorageStore,
  type PersistedStorage,
  projectOverrides,
} from "../persisted-store";
import { coerceField, isValidEndpointUrl } from "./endpoints-settings";

export interface SttServerOverrides {
  stt_base_url: string;
  stt_model: string;
  stt_language: string;
}

export type SttServerStorage = PersistedStorage<SttServerOverrides>;

/** The text-input rows of the STT server, in the shape the endpoint form and its field table read. */
export const STT_SERVER_FIELD_SPECS = [
  { key: "stt_base_url", kind: "url", labelKey: "endpoints.stt_base_url.label", resetGroup: "stt" },
  { key: "stt_model", kind: "string", labelKey: "endpoints.stt_model.label", resetGroup: "stt" },
  {
    key: "stt_language",
    kind: "string",
    labelKey: "endpoints.stt_language.label",
    resetGroup: "stt",
  },
] as const;

const EMPTY: SttServerOverrides = { stt_base_url: "", stt_model: "", stt_language: "" };

export function createSttServerSettings(opts?: { storage?: SttServerStorage }) {
  return createOverrideRecordSettings<SttServerOverrides>({
    storage: opts?.storage,
    empty: EMPTY,
    accept: (_key, v) => coerceField(v),
  });
}

/** Layers the non-empty overrides onto a copy of `base`; an invalid address is ignored, as in mergeEndpoints. */
export function mergeSttServer(base: EndpointsConfig, ov: SttServerOverrides): EndpointsConfig {
  const out: EndpointsConfig = { ...base };
  for (const spec of STT_SERVER_FIELD_SPECS) {
    const t = ov[spec.key].trim();
    if (t !== "" && (spec.kind !== "url" || isValidEndpointUrl(t))) out[spec.key] = t;
  }
  return out;
}

/** The bundled STT server as placeholders, or undefined while the config has not loaded. */
export function sttServerDefaultsOf(config: {
  get(): { endpoints: EndpointsConfig };
}): SttServerOverrides | undefined {
  try {
    const e = config.get().endpoints;
    return projectOverrides(EMPTY, (key) => e[key] ?? "");
  } catch {
    return undefined;
  }
}

/** localStorage adapter; the key is device-wide, outside the per-preset key list. */
export function localStorageSttServerStorage(key = "yui.stt-server"): SttServerStorage {
  return localStorageStore<SttServerOverrides>(key);
}
