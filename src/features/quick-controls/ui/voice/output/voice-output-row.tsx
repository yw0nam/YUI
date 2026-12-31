/** The switch for her voice; while a Focus holds it off, its line says until when. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import type { VoiceOutput } from "../../../../../settings/voice/output/voice-output";
import { StoreSwitchRow } from "../../switches/store-switch-row";

interface VoiceOutputRowProps {
  voiceOutput: VoiceOutput;
  log: Logger;
}

export function VoiceOutputRow({ voiceOutput, log }: VoiceOutputRowProps) {
  const held = useSyncExternalStore(voiceOutput.subscribe, voiceOutput.isHeldByFocus);
  return (
    <StoreSwitchRow
      className="yui-tts-switch"
      labelKey="tts_output.label"
      subKey={held ? "tts_output.focus_sub" : undefined}
      ariaKey="tts_output.label"
      store={voiceOutput}
      logKey="tts_output_toggle"
      log={log}
    />
  );
}
