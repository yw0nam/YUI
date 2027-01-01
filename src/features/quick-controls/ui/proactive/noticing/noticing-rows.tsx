/** Two folded rows: what she remembers and who picks the moment, for every character, and why the edited one speaks up. */

import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { Logger } from "../../../../../logger";
import { mayAsk } from "../../../../../settings/noticing/decision-health-settings";
import {
  DECISION_PROVIDER_INFO,
  decisionModelName,
} from "../../../../../settings/noticing/decision-providers";
import { windowPictureState } from "../../../../../settings/noticing/noticing-settings";
import { noticingTiming } from "../../../../../settings/noticing/noticing-timing-settings";
import { firstBlockedTrouble } from "../../../../../settings/noticing/trouble-order";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { TroubleLine } from "../../../../../ui/controls/trouble-line/trouble-line";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import type { ExcludedAppsListProps } from "../../excluded-apps/excluded-apps-list";
import { ExcludedAppsRow } from "../../excluded-apps/excluded-apps-row";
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
import { TimingRow } from "./timing-row";
import { useActivityStatus } from "./use-activity-status";
import { useDecisionConnection } from "./use-decision-connection";
import { useForget } from "./use-forget";
import "./noticing-rows.css";

export interface NoticingRowsProps {
  deps: NoticingDeps;
  excludedApps: ExcludedAppsListProps["excludedApps"];
  listOpenApps: ExcludedAppsListProps["listOpenApps"];
  /** Whether front-window capture works on this OS. */
  frontWindowSupported?: () => Promise<boolean>;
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
  frontWindowSupported,
  agent,
  openConnection,
  revision,
  log,
}: NoticingRowsProps) {
  const { settings, timing, reasons, activity, openScreenSettings } = deps;
  const { enabled, paused, setUp, sendConversation, sendWindowImage, windowImageSetUp } =
    useSnapshot(settings.get, settings.subscribe);
  const timingOverrides = useSyncExternalStore(timing.subscribe, timing.current);
  const agentConnected = useSyncExternalStore(agent.subscribe, agent.get);
  const connection = useDecisionConnection(deps);
  const forget = useForget(activity, log);
  const [timingNotice, setTimingNotice] = useState("");
  useEffect(() => {
    if (forget.result) setTimingNotice("");
  }, [forget.result]);
  const group = useRef<HTMLDivElement>(null);
  const { provider, accepted } = connection;

  const [supported, setSupported] = useState(true);
  useEffect(() => {
    let active = true;
    void frontWindowSupported?.().then(
      (ok) => {
        if (active) setSupported(ok);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [frontWindowSupported]);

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

  const settleSeconds = Math.round(noticingTiming(timingOverrides).settle_ms / 1_000);
  const picState = windowPictureState({
    sendWindowImage,
    windowImageSetUp,
    supported,
    titlesReadable,
  });

  const statement = (
    <Statement
      provider={provider}
      titlesReadable={titlesReadable}
      talk={sendConversation}
      sendWindowImage={sendWindowImage}
      supported={supported}
      seconds={settleSeconds}
    />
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
  const picture = (
    <SwitchRow
      className="yui-noticing-picture-switch"
      label={t("noticing.pic_label")}
      ariaLabel={t("noticing.pic_label")}
      sub={
        picState === "unsupported"
          ? t("screenshot.window_using_unsupported")
          : !titlesReadable
            ? t("noticing.pic_needs_perm")
            : t("noticing.pic_sub", {
                company: DECISION_PROVIDER_INFO[provider].company,
                seconds: settleSeconds,
              })
      }
      checked={picState !== "unsupported" && sendWindowImage}
      ariaDisabled={picState === "unsupported"}
      onCheckedChange={settings.setSendWindowImage}
    />
  );

  const setup = (
    <>
      <ConnectionFields connection={connection} named />
      <KeyTrouble connection={connection} running={false} remembers={false} />
      {talk}
      {picture}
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
    blocked = (
      <TroubleLine
        danger
        text={t("screenshot.permission_off")}
        fix={
          openScreenSettings ? (
            <Button variant="link" onClick={openScreenSettings}>
              {t("capture.action_screen_settings")}
            </Button>
          ) : null
        }
        rest={t("perm.rest_titles")}
        restLabel={t("settings.about", { title: t("capture.blocked") })}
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
      <ExcludedAppsRow
        excludedApps={excludedApps}
        listOpenApps={listOpenApps}
        revision={revision}
        note={t("noticing.excluded_note")}
      />
      <TimingRow
        store={timing}
        overrides={timingOverrides}
        picState={picState}
        onChange={() => setTimingNotice("")}
        onResetAnnounce={setTimingNotice}
      />
      <ForgetRow forget={forget} />
      {talk}
      {picture}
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
      {/* Outside the rows, so a closed one never silences a delete's or reset's end. */}
      <p className="yui-noticing__live" role="status">
        {timingNotice || forget.result}
      </p>
    </>
  );
}
