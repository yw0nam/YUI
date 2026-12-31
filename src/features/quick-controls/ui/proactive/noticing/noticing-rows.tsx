/** Two folded rows: what she remembers and who picks the moment, for every character, and why the edited one speaks up. */

import { type ReactNode, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { Logger } from "../../../../../logger";
import { mayAsk } from "../../../../../settings/noticing/decision-health-settings";
import { decisionModelName } from "../../../../../settings/noticing/decision-providers";
import { firstBlockedTrouble } from "../../../../../settings/noticing/trouble-order";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { TroubleLine } from "../../../../../ui/controls/trouble-line/trouble-line";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import {
  ExcludedAppsList,
  type ExcludedAppsListProps,
} from "../../excluded-apps/excluded-apps-list";
import { SwitchRow } from "../../switches/switch-row";
import { openAndFocus } from "../../tabs/open-and-focus";
import { ReasonsRow } from "../reasons/reasons-row";
import type { AgentConnected } from "./agent-connected";
import { ConnectionFields } from "./connection-fields";
import { ForgetRow } from "./forget-row";
import { KeyTrouble } from "./key-trouble";
import type { NoticingDeps } from "./noticing-deps";
import { DECISION_KEY_TARGET, NOTICING_TARGET } from "./noticing-focus";
import { RememberRow } from "./remember-row";
import { Statement } from "./statement";
import { useActivityStatus } from "./use-activity-status";
import { useDecisionConnection } from "./use-decision-connection";
import { useForget } from "./use-forget";
import "./noticing-rows.css";

export interface NoticingRowsProps {
  deps: NoticingDeps;
  excludedApps: ExcludedAppsListProps["excludedApps"];
  listOpenApps: ExcludedAppsListProps["listOpenApps"];
  /** Whether the edited character's agent can write her lines. */
  agent: AgentConnected;
  openConnection(): void;
  /** Moves when Settings opens. */
  revision: number;
  log: Logger;
}

export function NoticingRows({
  deps,
  excludedApps,
  listOpenApps,
  agent,
  openConnection,
  revision,
  log,
}: NoticingRowsProps) {
  const { settings, reasons, activity, openScreenSettings } = deps;
  const { enabled, paused, setUp, sendConversation } = useSnapshot(
    settings.get,
    settings.subscribe,
  );
  const apps = useSnapshot(excludedApps.get, excludedApps.subscribe);
  const agentConnected = useSyncExternalStore(agent.subscribe, agent.get);
  const connection = useDecisionConnection(deps);
  const forget = useForget(activity, log);
  const group = useRef<HTMLDivElement>(null);
  const { provider, accepted } = connection;

  const running = enabled && !paused;
  const { recordOpen, titlesReadable } = useActivityStatus(activity, revision);
  const cannotAsk = !accepted || !mayAsk(deps.health.current(), Date.now());
  const needsLook = running && (cannotAsk || !recordOpen || !agentConnected || !titlesReadable);
  const value = needsLook
    ? "noticing.sign_trouble"
    : `noticing.state_${running ? "on" : enabled ? "paused" : "off"}`;
  const land = (target: string): void => {
    openAndFocus(group.current?.querySelector(target));
  };

  const statement = (
    <Statement provider={provider} titlesReadable={titlesReadable} talk={sendConversation} />
  );
  const talk = (
    <SwitchRow
      label={t("noticing.talk_label")}
      ariaLabel={t("noticing.talk_label")}
      sub={t("noticing.talk_sub")}
      checked={sendConversation}
      onCheckedChange={settings.setSendConversation}
    />
  );

  const setup = (
    <>
      <ConnectionFields connection={connection} named />
      <KeyTrouble connection={connection} running={false} remembers={false} />
      {talk}
      {statement}
      <div className="yui-noticing__start">
        <Button
          variant="primary"
          disabled={!accepted}
          onClick={() => {
            flushSync(() => settings.setEnabled(true));
            land(NOTICING_TARGET);
          }}
        >
          {t("noticing.turn_on")}
        </Button>
      </div>
    </>
  );

  let blocked: ReactNode = null;
  const blockedKind = running
    ? firstBlockedTrouble({ agentConnected, recordOn: recordOpen, titlesReadable })
    : null;
  if (blockedKind === "agent") {
    const text = t("noticing.trouble_agent");
    blocked = (
      <TroubleLine
        danger
        text={text}
        fix={
          <Button variant="link" onClick={openConnection}>
            {t("noticing.fix_agent")}
          </Button>
        }
        rest={t("noticing.rest_agent")}
        restLabel={t("settings.about", { title: text })}
      />
    );
  } else if (blockedKind === "record") {
    const text = t("noticing.trouble_record");
    blocked = (
      <TroubleLine
        danger
        text={text}
        rest={t("noticing.rest_record")}
        restLabel={t("settings.about", { title: text })}
      />
    );
  } else if (blockedKind === "titles") {
    const text = t("noticing.trouble_titles");
    blocked = (
      <TroubleLine
        danger
        text={text}
        fix={
          openScreenSettings ? (
            <Button variant="link" onClick={openScreenSettings}>
              {t("capture.action_screen_settings")}
            </Button>
          ) : null
        }
        rest={t("noticing.rest_titles")}
        restLabel={t("settings.about", { title: text })}
      />
    );
  }

  const controls = (
    <>
      <RememberRow
        settings={settings}
        state={{ enabled, paused }}
        accepted={accepted}
        recordOpen={recordOpen}
        keeps={!(forget.step === "done" && forget.span === "all")}
        onDelete={() => land(".yui-noticing__forget button")}
      />
      {blocked}
      <DisclosureRow label={t("noticing.who_label")} value={decisionModelName(provider)}>
        <ConnectionFields connection={connection} named={false} />
      </DisclosureRow>
      <KeyTrouble
        connection={connection}
        running={running}
        remembers={running && recordOpen}
        onKey={() => land(DECISION_KEY_TARGET)}
      />
      {talk}
      <DisclosureRow
        label={t("excluded_apps.label")}
        value={apps.length > 0 ? apps.join(", ") : t("playful.excluded_none")}
      >
        <ExcludedAppsList
          excludedApps={excludedApps}
          listOpenApps={listOpenApps}
          revision={revision}
          named={false}
        />
        <p className="yui-noticing__note">{t("noticing.excluded_note")}</p>
      </DisclosureRow>
      <ForgetRow forget={forget} />
      {statement}
    </>
  );

  return (
    <>
      <div className="yui-group yui-noticing" ref={group}>
        <DisclosureRow
          label={t("noticing.title")}
          value={t(value)}
          tone={needsLook ? "danger" : undefined}
        >
          {setUp ? controls : setup}
        </DisclosureRow>
        <ReasonsRow
          store={reasons}
          rest={
            !enabled
              ? { why: "off", go: "speaking_reasons.turn_on", onGo: () => land(NOTICING_TARGET) }
              : paused
                ? { why: "paused", go: "noticing.resume", onGo: () => settings.setPaused(false) }
                : cannotAsk
                  ? { why: "unavailable" }
                  : null
          }
        />
      </div>
      {/* Outside the rows, so a closed one never silences a delete's end. */}
      <p className="yui-noticing__live" role="status">
        {forget.result}
      </p>
    </>
  );
}
