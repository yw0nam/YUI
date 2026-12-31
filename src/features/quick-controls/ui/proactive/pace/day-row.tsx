/** The edited character's day: the strip and the span editor in one card, the row opening the spans in place. */

import { useSyncExternalStore } from "react";
import type { PersonaConfig } from "../../../../../config/validators/persona/types";
import type { Logger } from "../../../../../logger";
import type { ActiveHoursSettingsStore } from "../../../../../settings/active-hours/active-hours-settings";
import { spansInUse } from "../../../../../settings/active-hours/card-active-hours";
import type { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import type { ScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { getLocale, t } from "../../../../../ui/i18n";
import { presetDisplayName } from "../../../../../ui/preset-display-name";
import { ActiveHoursEditor } from "../../persona/active-hours/active-hours-editor";
import { presetEntry } from "../../persona/card/card-entry";
import { TabGroup } from "../../tabs/tab-group";
import { DayStrip } from "./day-strip";

const subscribeNever = () => () => {};
const noSpans = () => null;

export interface DayRowProps {
  activeHoursSettings?: ActiveHoursSettingsStore;
  agentSettings: Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;
  getPersona?: () => PersonaConfig | undefined;
  schedule: ScheduleSettings;
  log: Logger;
}

export function DayRow({
  activeHoursSettings,
  agentSettings,
  getPersona,
  schedule,
  log,
}: DayRowProps) {
  const edited = useSyncExternalStore(
    activeHoursSettings?.subscribe ?? subscribeNever,
    activeHoursSettings ? () => activeHoursSettings.current().spans : noSpans,
  );
  const userCard = useSyncExternalStore(
    agentSettings.subscribe,
    () => agentSettings.current().card,
  );
  const spans = spansInUse(edited, userCard ?? getPersona?.()?.cards[getLocale()]);
  const entry = presetEntry();
  const name = presetDisplayName(entry, { card: userCard, persona: getPersona?.() });

  return (
    <TabGroup
      scope="character"
      title={t("day_strip.label", { name })}
      help={t("active_hours.foot")}
    >
      <div className="yui-group">
        <DayStrip spans={spans} schedule={schedule} entry={entry} />
        {activeHoursSettings ? (
          <DisclosureRow
            className="yui-day-row"
            label={t("active_hours.label")}
            value={t("day_strip.change")}
          >
            <ActiveHoursEditor
              store={activeHoursSettings}
              spans={spans}
              edited={edited !== null}
              log={log}
            />
          </DisclosureRow>
        ) : null}
      </div>
    </TabGroup>
  );
}
