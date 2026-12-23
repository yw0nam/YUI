/** The Proactive page: how often she speaks up over her day, the sources, then Advanced. */

import { useMemo, useRef, useSyncExternalStore } from "react";
import type { RateLimitDefaults } from "../../../../settings/backend/guardrails-settings";
import type { ScreenOverrides } from "../../../../settings/capture/screen-settings";
import { t } from "../../../../ui/i18n";
import { presetDisplayName } from "../../../../ui/preset-display-name";
import { useSnapshot } from "../../../../ui/use-snapshot/use-snapshot";
import { presetEntry } from "../persona/card/card-entry";
import { SectionHead } from "../sections/section-head/section-head";
import { AdvancedSection } from "./advanced/advanced-section";
import { CueListGroup } from "./cue-list/cue-list-group";
import { NoticingSection, type NoticingSectionHandle } from "./noticing/noticing-section";
import { PaceSection } from "./pace/pace-section";
import type { ProactivePageDeps } from "./proactive-page";
import { ReasonsSection } from "./reasons/reasons-section";
import { ScreenGroup } from "./screen/screen-group";
import { SignalsGroup } from "./signals/signals-group";
import { ThreadsGroup } from "./threads/threads-group";

const MINUTES = { kind: "minutes", field: "idle_min" } as const;
const noOpenApps = async (): Promise<readonly string[]> => [];
const TIME = { kind: "time", field: "time" } as const;

export function ProactivePageView({
  basePaceSettings,
  activeHoursSettings,
  agentSettings,
  getPersona,
  scheduleSettings,
  proactiveSettings,
  openPersona,
  proactiveGapSettings,
  presenceSettings,
  rateLimitSettings,
  rateLimitDefaults,
  screenSettings,
  screenKnobSettings,
  screenDefaults,
  agentNotifySettings,
  threadTurnsSettings,
  threadReactionsSettings,
  threadReactionThresholdsSettings,
  noticing,
  excludedAppsSettings,
  listOpenApps = noOpenApps,
  boundId,
  workflowSettings,
  log,
  revision,
}: Omit<ProactivePageDeps, "getRateLimitDefaults" | "getScreenDefaults"> & {
  rateLimitDefaults: RateLimitDefaults | undefined;
  screenDefaults: ScreenOverrides | undefined;
  /** Bumped by a refresh, so the page re-reads the defaults, her face and name, and the clock. */
  revision: number;
}) {
  // One read per cue store, shared by everything on the page that shows its entries.
  const proactive = useSnapshot(proactiveSettings.get, proactiveSettings.subscribe);
  const schedule = useSnapshot(scheduleSettings.get, scheduleSettings.subscribe);

  const card = useSyncExternalStore(agentSettings.subscribe, () => agentSettings.current().card);
  const noticingSection = useRef<NoticingSectionHandle>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the preset is re-read once per open, not on every render
  const entry = useMemo(() => presetEntry(), [revision]);

  return (
    <>
      {basePaceSettings ? (
        <PaceSection
          basePaceSettings={basePaceSettings}
          openPersona={openPersona}
          activeHoursSettings={activeHoursSettings}
          agentSettings={agentSettings}
          getPersona={getPersona}
          proactive={proactive}
          schedule={schedule}
          revision={revision}
        />
      ) : null}
      {noticing ? (
        <>
          <NoticingSection
            deps={noticing}
            excludedApps={excludedAppsSettings}
            listOpenApps={listOpenApps}
            revision={revision}
            handle={noticingSection}
          />
          <ReasonsSection
            store={noticing.reasons}
            settings={noticing.settings}
            characterName={presetDisplayName(entry, { card, persona: getPersona?.() })}
            onTurnOn={() => noticingSection.current?.focusNext()}
            onCheckKey={() => noticingSection.current?.focusKey()}
          />
        </>
      ) : null}
      <div className="yui-sec">
        <SectionHead title={t("reactions.reacts_title")} />
        <CueListGroup
          snapshot={proactive}
          store={proactiveSettings}
          title={t("cue.proactive_title")}
          sub={t("cue.proactive_sub")}
          foldTitle={t("cue.proactive_fold")}
          trigger={MINUTES}
          addLabel={t("cue.proactive_add")}
        />
        <CueListGroup
          snapshot={schedule}
          store={scheduleSettings}
          title={t("cue.schedule_title")}
          sub={t("cue.schedule_sub")}
          note={t("cue.schedule_note")}
          foldTitle={t("cue.schedule_fold")}
          trigger={TIME}
          addLabel={t("cue.schedule_add")}
        />
        {screenSettings && screenKnobSettings ? (
          <ScreenGroup
            settings={screenSettings}
            log={log}
            store={screenKnobSettings}
            defaults={screenDefaults}
          />
        ) : null}
        {threadReactionsSettings ? (
          <ThreadsGroup
            settings={threadReactionsSettings}
            log={log}
            store={threadReactionThresholdsSettings}
          />
        ) : null}
        {agentNotifySettings ? (
          <SignalsGroup
            log={log}
            store={agentNotifySettings}
            threadTurns={threadTurnsSettings}
            boundId={boundId ?? null}
            workflowStore={workflowSettings}
          />
        ) : null}
      </div>
      {proactiveGapSettings || presenceSettings || rateLimitSettings ? (
        <AdvancedSection
          proactiveGapSettings={proactiveGapSettings}
          presenceSettings={presenceSettings}
          rateLimitSettings={rateLimitSettings}
          rateLimitDefaults={rateLimitDefaults}
        />
      ) : null}
    </>
  );
}
