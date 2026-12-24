/** What the decision model's last answer says about the key, while it is not a working one. */

import { DECISION_PROVIDER_INFO } from "../../../../../settings/noticing/decision-providers";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import { KeyLink } from "../../sections/key-entry/key-link";
import { quotaTime } from "./quota-time";
import { TroubleLine } from "./trouble-line";
import type { DecisionConnectionView } from "./use-decision-connection";

interface KeyTroubleProps {
  connection: DecisionConnectionView;
  /** She remembers now, so a failure stops only what she says about it. */
  running: boolean;
  /** Opens the key field; absent while the field stands right above. */
  onKey?: () => void;
}

export function KeyTrouble({ connection, running, onKey }: KeyTroubleProps) {
  const { provider, state, resetsAt, edited, check } = connection;
  const { company, keyUrl } = DECISION_PROVIDER_INFO[provider];
  const until = running ? ` ${t("noticing.rest_until")}` : "";
  const toKey = (label: string) =>
    onKey ? (
      <Button variant="link" onClick={onKey}>
        {t(label)}
      </Button>
    ) : null;

  if (edited) return null;
  if (state === "refused") {
    return (
      <TroubleLine
        danger
        text={t("noticing.trouble_refused", { company })}
        fix={toKey("noticing.fix_refused") ?? <KeyLink url={keyUrl} labelKey="noticing.key_new" />}
        rest={t(`noticing.${provider}.rest_refused`) + until}
      />
    );
  }
  if (state === "used_up") {
    const time = resetsAt ? quotaTime(Date.parse(resetsAt), Date.now()) : "";
    return (
      <TroubleLine
        text={t(`noticing.${provider}.trouble_used_up`)}
        fix={
          provider === "alibaba" ? (
            <KeyLink url={keyUrl} labelKey="noticing.account_open" />
          ) : (
            toKey("noticing.key_other")
          )
        }
        rest={t(`noticing.${provider}.rest_used_up`, { time }) + until}
      />
    );
  }
  if (state === "unreachable") {
    return (
      <TroubleLine
        text={t("noticing.trouble_unreachable", { company })}
        fix={
          <Button variant="link" onClick={() => void check()}>
            {t("noticing.check_again")}
          </Button>
        }
        rest={running ? t("noticing.rest_unreachable") : undefined}
      />
    );
  }
  return state === "unchecked" && running ? (
    <TroubleLine
      danger
      text={t("noticing.trouble_unchecked")}
      fix={toKey("noticing.fix_unchecked")}
      rest={t("noticing.rest_until")}
    />
  ) : null;
}
