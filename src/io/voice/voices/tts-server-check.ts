/** Asks the TTS server whether it answers: the voice list where it comes from the server, else the model list. */

import type { TtsProviderName } from "../../../contract";
import { selectFetch } from "../../http/select-fetch";
import type { ServerCheck } from "../../http/server-check";
import { ttsAdapterOf } from "../tts-providers/tts-adapters";
import type { VoiceListOutcome } from "./voice-list-refresh";

/** Resolves null when there is no TTS URL to check, or a newer refresh took the answer. */
export function createTtsServerCheck(deps: {
  getEndpoints: () => { tts_base_url?: string; tts_provider?: TtsProviderName } | null;
  getApiKey: () => Promise<string | undefined>;
  refreshVoiceList: () => Promise<VoiceListOutcome>;
  adapters?: typeof import("../tts-providers/tts-adapters").TTS_ADAPTERS;
  /** Environment fetch selection; absent uses the shared selectFetch. */
  selectFetch?: typeof selectFetch;
}): () => Promise<ServerCheck | null> {
  return async () => {
    const eps = deps.getEndpoints();
    if (!eps?.tts_base_url) return null;
    const adapter = ttsAdapterOf(eps, deps.adapters);
    if (adapter.checkHealth) {
      const apiKey = await deps.getApiKey();
      const f = (await (deps.selectFetch ?? selectFetch)()) ?? globalThis.fetch;
      return adapter.checkHealth({ baseUrl: eps.tts_base_url, apiKey, fetch: f });
    }
    const outcome = await deps.refreshVoiceList();
    return outcome.kind === "skipped" ? null : outcome;
  };
}
