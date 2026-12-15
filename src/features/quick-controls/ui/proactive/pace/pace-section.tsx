/** How often she speaks up: the device-wide base pace over her day, its foot line, and the link to Persona › Active hours. */

import { useSyncExternalStore } from "react";
import type {
  BasePace,
  BasePaceSettingsStore,
} from "../../../../../settings/active-hours/base-pace-settings";
import { Segment } from "../../../../../ui/controls/segment/segment";
import { t } from "../../../../../ui/i18n";
import { SectionHead } from "../../sections/section-head/section-head";
import { DayStrip } from "./day-strip";

const PACES: readonly BasePace[] = ["low", "normal", "high"];

export function PaceSection({
  basePaceSettings,
  openPersona,
  ...day
}: { basePaceSettings: BasePaceSettingsStore; openPersona(): void } & Omit<
  Parameters<typeof DayStrip>[0],
  "pace"
>) {
  const pace = useSyncExternalStore(basePaceSettings.subscribe, () => basePaceSettings.get().pace);
  return (
    <div className="yui-sec">
      <SectionHead title={t("base_pace.title")} />
      <Segment
        className="yui-base-pace-seg"
        options={PACES.map((value) => ({ value, label: t(`active_hours.pace_${value}`) }))}
        value={pace}
        label={t("base_pace.title")}
        onValueChange={basePaceSettings.setPace}
      />
      <DayStrip pace={pace} {...day} />
      <p className="yui-sec__foot">{t("base_pace.foot")}</p>
      <p className="yui-sec__foot">
        {t("base_pace.link_lead")}{" "}
        <button
          className="yui-link-btn yui-page-link yui-base-pace__link"
          type="button"
          onClick={openPersona}
        >
          {t("base_pace.link")}
        </button>
      </p>
    </div>
  );
}
