/** One adapter per TTS provider, looked up by the endpoint's provider name. */

import { ttsProviderOf } from "../../../config/tts-provider";
import type { EndpointsConfig, TtsProviderName } from "../../../contract";
import { FishAdapter } from "./fish-adapter";
import { IrodoriAdapter } from "./irodori-adapter";
import { OpenAiAdapter } from "./openai-adapter";
import { Qwen3TtsAdapter } from "./qwen3-tts-adapter";
import { StyleBertVits2Adapter } from "./style-bert-vits2-adapter";
import type { TtsProviderAdapter } from "./tts-provider-adapter";

export const TTS_ADAPTERS: Record<TtsProviderName, TtsProviderAdapter> = {
  irodori: new IrodoriAdapter(),
  openai: new OpenAiAdapter(),
  fish: new FishAdapter(),
  "qwen3-tts": new Qwen3TtsAdapter(),
  "style-bert-vits2": new StyleBertVits2Adapter(),
};

export function ttsAdapterOf(
  eps: Pick<EndpointsConfig, "tts_provider">,
  adapters: typeof TTS_ADAPTERS = TTS_ADAPTERS,
): TtsProviderAdapter {
  return adapters[ttsProviderOf(eps)];
}
