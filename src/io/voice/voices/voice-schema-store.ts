/** One window's voice schema snapshot for the live TTS scope. */

import { trimTrailingSlashes } from "../../../config/server-url";
import type { VoiceSchema } from "../../../contract";

export interface VoiceSchemaScope {
  provider: string;
  baseUrl?: string;
  model?: string;
  voicesByModel: boolean;
  defaultModel: string;
}

export interface VoiceSchemaStore {
  get(scope: string): VoiceSchema | null;
  set(scope: string, schema: VoiceSchema | null): void;
  clear(scope?: string): void;
  subscribe(listener: () => void): () => void;
}

export function voiceSchemaScopeKey(input: VoiceSchemaScope): string {
  const model = input.voicesByModel ? input.model || input.defaultModel : "";
  return `${input.provider}\n${trimTrailingSlashes(input.baseUrl ?? "")}\n${model}`;
}

/** JSON with object keys sorted at every depth, so reordered responses compare equal. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, v]) => `${JSON.stringify(key)}:${canonicalJson(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

export function createVoiceSchemaStore(): VoiceSchemaStore {
  let snapshot: { scope: string; schema: VoiceSchema } | null = null;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };

  return {
    get(scope) {
      return snapshot !== null && snapshot.scope === scope ? snapshot.schema : null;
    },
    set(scope, schema) {
      if (schema === null) {
        if (snapshot === null) return;
        snapshot = null;
        notify();
        return;
      }
      if (
        snapshot !== null &&
        snapshot.scope === scope &&
        canonicalJson(snapshot.schema) === canonicalJson(schema)
      ) {
        return;
      }
      snapshot = { scope, schema };
      notify();
    },
    clear(scope) {
      if (snapshot === null) return;
      if (scope !== undefined && snapshot.scope !== scope) return;
      snapshot = null;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
