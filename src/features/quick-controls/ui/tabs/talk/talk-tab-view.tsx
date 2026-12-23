/** The Talk first tab: pace, the day row, the cue rows, noticing with her reasons, then the rare rows in Advanced. */

import { useSyncExternalStore } from "react";
import type { PersonaConfig } from "../../../../../config/validators/persona/types";
import type { Logger } from "../../../../../logger";
import type { ActiveHoursSettingsStore } from "../../../../../settings/active-hours/active-hours-settings";
import type { BasePaceSettingsStore } from "../../../../../settings/active-hours/base-pace-settings";
import type { createAgentNotifySettings } from "../../../../../settings/backend/agent-notify-settings";
import type { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import type {
  GuardrailsSettingsStore,
  RateLimitDefaults,
} from "../../../../../settings/backend/guardrails-settings";
import type { createWorkflowSettings } from "../../../../../settings/backend/workflow-settings";
import type {
  ScreenKnobSettingsStore,
  ScreenOverrides,
} from "../../../../../settings/capture/screen-settings";
import type {
  createProactiveSettings,
  ProactiveCue,
} from "../../../../../settings/cues/proactive-settings";
import type {
  createScheduleSettings,
  ScheduledCue,
} from "../../../../../settings/cues/schedule-settings";
import type {
  ClampedIntSettingsStore,
  FlagSettingsStore,
} from "../../../../../settings/persisted-store";
import type { ThreadReactionThresholdsSettingsStore } from "../../../../../settings/threads/thread-reaction-thresholds-settings";
import type { ThreadTurnsSettingsStore } from "../../../../../settings/threads/thread-turns-settings";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { GapRow, LimitRows, PresenceRow } from "../../proactive/advanced/advanced-rows";
import type { CueTrigger } from "../../proactive/cue-list/cue-row";
import { CueSourceRow } from "../../proactive/cue-list/cue-source-row";
import { NoticingRows, type NoticingRowsProps } from "../../proactive/noticing/noticing-rows";
import { useStandsIn } from "../../proactive/noticing/use-stands-in";
import { DayRow } from "../../proactive/pace/day-row";
import { PaceGroup } from "../../proactive/pace/pace-group";
import { QuietRow } from "../../proactive/reasons/quiet-row";
import { ScreenRow } from "../../proactive/screen/screen-row";
import { SignalsRow } from "../../proactive/signals/signals-row";
import { ThreadsRow } from "../../proactive/threads/threads-row";
import { WorkflowsRow } from "../../proactive/workflows/workflows-row";
import { TabAdvanced } from "../tab-advanced";
import { TabGroup } from "../tab-group";

const subscribeNever = () => () => {};

const MINUTES: CueTrigger<ProactiveCue> = { kind: "minutes", field: "idle_min" };
const TIME: CueTrigger<ScheduledCue> = { kind: "time", field: "time" };

/** Joins the sentences a group's help holds, or undefined when it has none. */
function helpOf(...notes: (string | false)[]): string | undefined {
  let text = "";
  for (const note of notes) {
    if (!note) continue;
    text = text ? `${text} ${note}` : note;
  }
  return text || undefined;
}

export interface TalkTabViewProps {
  basePaceSettings?: BasePaceSettingsStore;
  activeHoursSettings?: ActiveHoursSettingsStore;
  agentSettings: Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;
  getPersona?: () => PersonaConfig | undefined;
  scheduleSettings: ReturnType<typeof createScheduleSettings>;
  proactiveSettings: ReturnType<typeof createProactiveSettings>;
  proactiveGapSettings?: ClampedIntSettingsStore;
  presenceSettings?: ClampedIntSettingsStore;
  rateLimitSettings?: GuardrailsSettingsStore;
  getRateLimitDefaults?: () => RateLimitDefaults | undefined;
  screenSettings?: FlagSettingsStore;
  screenKnobSettings?: ScreenKnobSettingsStore;
  getScreenDefaults?: () => ScreenOverrides | undefined;
  agentNotifySettings?: ReturnType<typeof createAgentNotifySettings>;
  threadTurnsSettings?: ThreadTurnsSettingsStore;
  threadReactionsSettings?: FlagSettingsStore;
  threadReactionThresholdsSettings?: ThreadReactionThresholdsSettingsStore;
  noticing?: Omit<NoticingRowsProps, "revision" | "log">;
  /** Moves when Settings opens. */
  revision: number;
  boundId?: string | null;
  workflowSettings: ReturnType<typeof createWorkflowSettings>;
  log: Logger;
}

export function TalkTabView({
  basePaceSettings,
  activeHoursSettings,
  agentSettings,
  getPersona,
  scheduleSettings,
  proactiveSettings,
  proactiveGapSettings,
  presenceSettings,
  rateLimitSettings,
  getRateLimitDefaults,
  screenSettings,
  screenKnobSettings,
  getScreenDefaults,
  agentNotifySettings,
  threadTurnsSettings,
  threadReactionsSettings,
  threadReactionThresholdsSettings,
  noticing,
  revision,
  boundId,
  workflowSettings,
  log,
}: TalkTabViewProps) {
  // One read per cue store, shared by everything on the tab that shows its entries.
  const proactive = useSnapshot(proactiveSettings.get, proactiveSettings.subscribe);
  const schedule = useSnapshot(scheduleSettings.get, scheduleSettings.subscribe);

  const noticingSettings = noticing?.deps.settings;
  const remembers = useSyncExternalStore(
    noticingSettings?.subscribe ?? subscribeNever,
    () => noticingSettings?.get().enabled ?? false,
  );
  const heldBy = useStandsIn(noticing?.deps) ? t("noticing.stands_in") : undefined;

  const showsScreen = Boolean(screenSettings && screenKnobSettings);
  const whenHelp = helpOf(
    showsScreen && t("screen.foot"),
    Boolean(threadReactionsSettings) && t("threadReactions.help"),
  );
  const countsHelp = helpOf(
    Boolean(proactiveGapSettings) && t("reactions.pacer_gap_sub"),
    Boolean(proactiveGapSettings) && t("reactions.pacer_gap_hint"),
    Boolean(rateLimitSettings) && t("reactions.rate_tier2_sub"),
    Boolean(rateLimitSettings) && t("reactions.rate_addressed_sub"),
  );
  const signalsHelp = helpOf(
    Boolean(agentNotifySettings) && t("agentNotify.sub"),
    Boolean(agentNotifySettings) && t("workflows.sub"),
  );
  const hasCounts = Boolean(proactiveGapSettings || presenceSettings || rateLimitSettings);
  const hasAdvanced = hasCounts || Boolean(agentNotifySettings);

  return (
    <>
      {basePaceSettings ? <PaceGroup store={basePaceSettings} /> : null}
      {basePaceSettings ? (
        <DayRow
          activeHoursSettings={activeHoursSettings}
          agentSettings={agentSettings}
          getPersona={getPersona}
          schedule={schedule}
          log={log}
        />
      ) : null}
      <TabGroup scope="all" title={t("talk.group_when")} help={whenHelp}>
        <div className="yui-group">
          <CueSourceRow
            snapshot={schedule}
            store={scheduleSettings}
            label={t("cue.schedule_title")}
            trigger={TIME}
            addLabel={t("cue.schedule_add")}
            lead={
              <div className="yui-talk__notes">
                <p>{t("cue.schedule_sub")}</p>
                <p>{t("cue.schedule_note")}</p>
                <p>{t("base_pace.foot")}</p>
              </div>
            }
          />
          <CueSourceRow
            snapshot={proactive}
            store={proactiveSettings}
            label={t("cue.proactive_title")}
            trigger={MINUTES}
            addLabel={t("cue.proactive_add")}
            heldBy={heldBy}
            lead={noticing && remembers ? <QuietRow store={noticing.deps.reasons} /> : null}
          />
          {showsScreen && screenSettings && screenKnobSettings ? (
            <ScreenRow
              settings={screenSettings}
              store={screenKnobSettings}
              defaults={getScreenDefaults?.()}
              heldBy={heldBy}
              log={log}
            />
          ) : null}
          {threadReactionsSettings ? (
            <ThreadsRow
              settings={threadReactionsSettings}
              store={threadReactionThresholdsSettings}
              log={log}
            />
          ) : null}
        </div>
      </TabGroup>
      {noticing ? (
        <TabGroup scope="all">
          <NoticingRows {...noticing} revision={revision} log={log} />
        </TabGroup>
      ) : null}
      {hasAdvanced ? (
        <TabAdvanced>
          {hasCounts ? (
            <TabGroup scope="all" title={t("talk.group_counts")} help={countsHelp}>
              <div className="yui-group">
                {proactiveGapSettings ? <GapRow store={proactiveGapSettings} /> : null}
                {presenceSettings ? <PresenceRow store={presenceSettings} /> : null}
                {rateLimitSettings ? (
                  <LimitRows store={rateLimitSettings} defaults={getRateLimitDefaults?.()} />
                ) : null}
              </div>
            </TabGroup>
          ) : null}
          {agentNotifySettings ? (
            <TabGroup scope="all" title={t("talk.group_signals")} help={signalsHelp}>
              <div className="yui-group">
                <SignalsRow
                  log={log}
                  store={agentNotifySettings}
                  threadTurns={threadTurnsSettings}
                  boundId={boundId ?? null}
                />
                <WorkflowsRow store={workflowSettings} log={log} />
              </div>
            </TabGroup>
          ) : null}
        </TabAdvanced>
      ) : null}
    </>
  );
}
