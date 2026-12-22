/** Style-Bert-VITS2 names each model after the folder containing its config. */

import { joinUrl } from "../../../config/server-url";
import { isObject } from "../../../config/validators/shared";
import { createLogger } from "../../../logger";
import { runVoiceList, type VoicesRequestOptions } from "./tts-voices";

export function listStyleBertVits2Voices(opts: VoicesRequestOptions, model: string) {
  return runVoiceList(
    opts,
    "Style-Bert-VITS2 model list timed out",
    opts.logger ?? createLogger("style-bert-vits2-voices"),
    async (fetchPage) => {
      const models = await fetchPage(joinUrl(opts.baseUrl, "/models/info"));
      if (!isObject(models)) throw new Error("Invalid model list");
      for (const info of Object.values(models)) {
        if (!isObject(info) || typeof info.config_path !== "string") {
          throw new Error("Invalid model config path");
        }
        if (info.config_path.split(/[\\/]/).at(-2) !== model) continue;
        if (!isObject(info.spk2id)) throw new Error("Invalid model speakers");
        const voices = Object.keys(info.spk2id).map((id) => ({ id }));
        const styles = isObject(info.style2id) ? Object.keys(info.style2id).sort() : [];
        return { kind: "ok" as const, voices, styles };
      }
      return { kind: "ok" as const, voices: [], styles: [] };
    },
  );
}
