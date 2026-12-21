/** One window's voice schema snapshot for the live TTS scope. */

import type { VoiceSchema } from "../../../contract";

export type VoiceSchemaScope = {
  provider: string;
  baseUrl?: string;
  model?: string;
  voicesByModel: boolean;
  defaultModel: string;
};

export type VoiceSchemaStore = {
  get(scope: string): VoiceSchema | null;
  set(scope: string, schema: VoiceSchema | null): void;
  clear(scope?: string): void;
  subscribe(listener: () => void): () => void;
};

export function voiceSchemaScopeKey(_input: VoiceSchemaScope): string {
  return "";
}

export function createVoiceSchemaStore(): VoiceSchemaStore {
  return {
    get: () => null,
    set: () => {},
    clear: () => {},
    subscribe: () => () => {},
  };
}