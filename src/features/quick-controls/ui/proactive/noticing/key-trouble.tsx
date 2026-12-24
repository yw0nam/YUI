/** What the decision model's last answer says about the key, while it is not a working one, and what Check again finds. */

import { useState } from "react";
import { DECISION_PROVIDER_INFO } from "../../../../../settings/noticing/decision-providers";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import { KeyLink } from "../../sections/key-entry/key-link";
import { KeyOk } from "./key-ok";
import { quotaTime } from "./quota-time";
import { TroubleLine } from "./trouble-line";
import type { DecisionConnectionView } from "./use-decision-connection";

interface KeyTroubleProps {
  connection: DecisionConnectionView;
  /** Remembering is on, so a key that is not checked stops her. */
  running: boolean;
  /** Apps and windows are stored now, so a failure stops only what she says about them. */
  remembers: boolean;
  /** Opens the key field; absent while the field stands right above. */
  onKey?: () => void;
}

export function KeyTrouble({ connection, running, remembers, onKey }: KeyTroubleProps) {
  const { provider, state, resetsAt, edited, check } = connection;
  const { company, keyUrl } = DECISION_PROVIDER_INFO[provider];
  const until = remembers ? ` ${t("noticing.rest_until")}` : "";
  // Asked from this line, whose outcome shows here; the key field shows its own.
  const [asked, setAsked] = useState(false);
  const toKey = (label: string) =>
    onKey ? (
      <Button variant="link" onClick={onKey}>
        {t(label)}
      </Button>
    ) : null;

  async function checkAgain(link: HTMLElement): Promise<void> {
    const above = link.closest(".yui-noticing__trouble")?.previousElementSibling;
    setAsked(onKey !== undefined);
    await check();
    // The link is gone while it checks, which drops the keyboard's place.
    if (document.activeElement !== document.body) return;
    const next =
      above?.nextElementSibling?.querySelector<HTMLElement>(".yui-noticing__box button") ??
      above?.querySelector<HTMLElement>("summary, .yui-key-entry__action");
    next?.focus();
  }

  if (edited) return null;
  if (asked && state === "checking") return <TroubleLine text={t("noticing.checking")} />;
  if (asked && state === "ok") return <KeyOk />;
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
          <Button variant="link" onClick={(event) => void checkAgain(event.currentTarget)}>
            {t("noticing.check_again")}
          </Button>
        }
        rest={remembers ? t("noticing.rest_unreachable") : undefined}
      />
    );
  }
  return state === "unchecked" && running ? (
    <TroubleLine
      danger
      text={t("noticing.trouble_unchecked")}
      fix={toKey("noticing.fix_unchecked")}
      rest={until.trim() || undefined}
    />
  ) : null;
}
