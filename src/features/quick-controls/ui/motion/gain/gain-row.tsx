/** The mouth-gain row: the lipsync gain slider, its readout, and its live preview on the avatar. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import {
  LIPSYNC_GAIN_MAX,
  LIPSYNC_GAIN_MIN,
} from "../../../../../settings/avatar/lipsync-settings";
import { Slider } from "../../../../../ui/controls/slider";
import { t } from "../../../../../ui/i18n";
import type { MotionPorts } from "../motion-ports";
import type { GainPreview } from "./gain-preview";

const formatGain = (gain: number): string =>
  Number.isInteger(gain) ? String(gain) : gain.toFixed(1);

export function GainRow({
  lipsync,
  preview,
  log,
}: {
  lipsync: MotionPorts["lipsync"];
  preview: GainPreview;
  log: Logger;
}) {
  const gain = useSyncExternalStore(lipsync.subscribe, () => lipsync.current().gain);

  function end(): void {
    preview.end();
    log.info("mouth_gain_change", { gain: lipsync.current().gain });
  }

  return (
    <div className="yui-gain">
      <div className="yui-gain__head">
        <span className="yui-gain__label">{t("expression.mouth_label")}</span>
        <span className="yui-gain__value yui-lipsync-gain__value">
          {t("expression.mouth_value", { n: formatGain(gain) })}
        </span>
      </div>
      <Slider
        className="yui-lipsync-gain__slider"
        label={t("expression.mouth_label")}
        min={LIPSYNC_GAIN_MIN}
        max={LIPSYNC_GAIN_MAX}
        step={0.1}
        value={gain}
        onValueChange={(next) => {
          lipsync.setGain(next);
          preview.show(next);
        }}
        // A keyboard step or a hidden-input change commits at once, so its preview lasts until blur.
        onValueCommitted={(_next, reason) => {
          if (reason !== "keyboard" && reason !== "input-change") end();
        }}
        onBlur={end}
      />
    </div>
  );
}
