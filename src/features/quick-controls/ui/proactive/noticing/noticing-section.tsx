/** What she notices: who helps her decide and what is sent, the key, the switch it unlocks, the excluded apps and the last hour. */

import { type Ref, useImperativeHandle, useRef } from "react";
import type { ActivityClient } from "../../../../../io/activity/activity-client";
import { nextMidnightPacific } from "../../../../../io/decision/decision-client";
import type { DecisionHealthSettingsStore } from "../../../../../settings/noticing/decision-health-settings";
import {
  DECISION_PROVIDERS,
  type DecisionKeySettings,
} from "../../../../../settings/noticing/decision-key-settings";
import type { NoticingSettingsStore } from "../../../../../settings/noticing/noticing-settings";
import type { SpeakingReasonsSettingsStore } from "../../../../../settings/noticing/speaking-reasons-settings";
import { Row } from "../../../../../ui/controls/row/row";
import { Select } from "../../../../../ui/controls/select/select";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import {
  ExcludedAppsGroup,
  type ExcludedAppsGroupProps,
} from "../../excluded-apps/excluded-apps-group";
import { SectionHead } from "../../sections/section-head/section-head";
import { SwitchRow } from "../../switches/switch-row";
import { AddressRow, type AddressRowHandle } from "./address-row";
import { DECISION_KEY_ID, DecisionKeyRow } from "./decision-key-row";
import { DeleteHourGroup } from "./delete-hour-group";
import { PROVIDER_INFO } from "./providers";
import { clockTime } from "./quota-time";
import { RememberRow } from "./remember-row";
import { Statement } from "./statement";
import { useDecisionConnection } from "./use-decision-connection";
import { useTitlesReadable } from "./use-titles-readable";
import "./noticing-section.css";

/** What the two noticing sections read and write. */
export interface NoticingDeps {
  settings: NoticingSettingsStore;
  keys: DecisionKeySettings;
  /** How the decision model last answered; the key check writes it too. */
  health: DecisionHealthSettingsStore;
  /** The edited character's own reasons. */
  reasons: SpeakingReasonsSettingsStore;
  activity: Pick<ActivityClient, "status" | "deleteSince">;
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  /** Opens the macOS Screen Recording pane; absent where there is none. */
  openScreenSettings?: () => void;
}

export interface NoticingSectionHandle {
  /** Puts the user on the next thing to do: the switch, or the key while the switch is locked. */
  focusNext(): void;
  focusKey(): void;
}

interface NoticingSectionProps {
  deps: NoticingDeps;
  excludedApps?: ExcludedAppsGroupProps["excludedApps"];
  listOpenApps: ExcludedAppsGroupProps["listOpenApps"];
  /** Moves when Settings opens. */
  revision: number;
  handle: Ref<NoticingSectionHandle>;
}

export function NoticingSection({
  deps,
  excludedApps,
  listOpenApps,
  revision,
  handle,
}: NoticingSectionProps) {
  const { settings, activity, openScreenSettings } = deps;
  const { enabled, paused, sendConversation } = useSnapshot(settings.get, settings.subscribe);
  const connection = useDecisionConnection(deps);
  const titlesReadable = useTitlesReadable(activity, revision);
  const section = useRef<HTMLDivElement>(null);
  const address = useRef<AddressRowHandle>(null);
  const { provider } = connection;
  const { company, needsAddress } = PROVIDER_INFO[provider];

  useImperativeHandle(handle, () => {
    const focusKey = (): void =>
      section.current?.querySelector<HTMLElement>(`#${DECISION_KEY_ID}`)?.focus();
    return {
      focusKey,
      focusNext(): void {
        const remember = section.current?.querySelector<HTMLButtonElement>(".yui-noticing-switch");
        if (remember?.disabled === false) remember.focus();
        else focusKey();
      },
    };
  });

  return (
    <div className="yui-sec yui-noticing" ref={section}>
      <SectionHead title={t("noticing.title")}>
        <span className="yui-sec__scope">{t("scope.every")}</span>
      </SectionHead>
      <div className="yui-group">
        <Row label={t("noticing.who_label")}>
          <Select
            value={provider}
            items={DECISION_PROVIDERS.map((value) => ({
              value,
              label: PROVIDER_INFO[value].company,
            }))}
            aria-label={t("noticing.who_label")}
            onValueChange={connection.pickProvider}
          />
          <p className="yui-noticing__line">
            {t(`noticing.${provider}.who_sub`, {
              time: clockTime(Date.parse(nextMidnightPacific(Date.now()))),
            })}
          </p>
        </Row>
        <Statement
          provider={provider}
          sendsConversation={sendConversation}
          titlesReadable={titlesReadable}
        />
        {needsAddress ? (
          <AddressRow
            address={connection.address}
            busy={connection.state === "checking"}
            onSave={connection.saveAddress}
            handle={address}
          />
        ) : null}
        <DecisionKeyRow
          key={provider}
          connection={connection}
          enabled={enabled}
          remembering={enabled && !paused}
          confirmAddress={() => !needsAddress || address.current?.confirm() === true}
        />
        <RememberRow
          settings={settings}
          state={{ enabled, paused }}
          accepted={connection.accepted}
          titlesReadable={titlesReadable}
          openScreenSettings={openScreenSettings}
        />
        <SwitchRow
          label={t("noticing.send_conversation_label")}
          ariaLabel={t("noticing.send_conversation_label")}
          sub={t("noticing.send_conversation_sub", { company })}
          checked={sendConversation}
          onCheckedChange={settings.setSendConversation}
        />
      </div>
      {excludedApps ? (
        <ExcludedAppsGroup
          excludedApps={excludedApps}
          listOpenApps={listOpenApps}
          revision={revision}
          hint={enabled ? undefined : t("noticing.excluded_first")}
          dimmed={false}
        />
      ) : null}
      <DeleteHourGroup activity={activity} />
    </div>
  );
}
