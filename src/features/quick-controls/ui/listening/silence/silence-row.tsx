/** The silence threshold row: its current wait at rest, and its slider when opened. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import type { createVadSettings } from "../../../../../settings/voice/vad-settings";
import { VAD_SILENCE_MAX, VAD_SILENCE_MIN } from "../../../../../settings/voice/vad-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Slider } from "../../../../../ui/controls/slider";
import { t } from "../../../../../ui/i18n";

type VadSettingsStore = ReturnType<typeof createVadSettings>;

/** Seconds with up to two decimals, minus a trailing zero: 1500 → "1.5", 1550 → "1.55". */
function formatSeconds(ms: number): string {
  return (ms / 1000).toFixed(2).replace(/\.?0+$/, "");
}

export function SilenceRow({ vad, log }: { vad: VadSettingsStore; log: Logger }) {
  const silenceMs = useSyncExternalStore(vad.subscribe, () => vad.current().silenceMs);
  const value = `${formatSeconds(silenceMs)}${t("voice_input.silence_unit")}`;

  return (
    <DisclosureRow className="yui-silence-row" label={t("voice_input.silence_label")} value={value}>
      <div className="yui-stack yui-vad">
        <Slider
          className="yui-vad__slider"
          label={t("voice_input.silence_aria")}
          valueText={value}
          min={VAD_SILENCE_MIN}
          max={VAD_SILENCE_MAX}
          step={50}
          value={silenceMs}
          onValueChange={(next) => vad.setSilenceMs(next)}
          onValueCommitted={(next) => log.info("vad_silence_change", { silenceMs: next })}
        />
      </div>
    </DisclosureRow>
  );
}
