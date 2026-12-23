/** The line under the key: that it works, or what went wrong with its next step. */

import { Button } from "../../../../../ui/controls/button/button";
import { Icon } from "../../../../../ui/glyph/icon/icon";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";
import { KeyLink } from "../../sections/key-entry/key-link";
import { PROVIDER_INFO } from "./providers";
import { quotaTime } from "./quota-time";
import type { DecisionConnectionView } from "./use-decision-connection";
import "../../../../../ui/controls/check-line/check-line.css";

interface KeyResultProps {
  connection: Pick<DecisionConnectionView, "provider" | "state" | "resetsAt">;
  /** Remembering is turned on, paused or not. */
  enabled: boolean;
  /** She remembers now, so a failure stops only her speaking up first. */
  remembering: boolean;
  /** Puts the user in the key field. */
  onOtherKey(): void;
}

export function KeyResult({ connection, enabled, remembering, onOtherKey }: KeyResultProps) {
  const { provider, state, resetsAt } = connection;
  const { company, keyUrl } = PROVIDER_INFO[provider];
  const on = remembering ? "_on" : "";

  if (state === "ok") {
    return (
      <p className="yui-noticing__ok yui-check__fade" role="status">
        {DONE_GLYPH}
        <span>{t(enabled ? "noticing.key_ok_on" : "noticing.key_ok")}</span>
      </p>
    );
  }
  if (state === "refused") {
    return (
      <div className="yui-check__err yui-check__fade" role="alert">
        <Icon name="warn" size={18} />
        <div>
          {t(`noticing.${provider}.refused${on}`)}{" "}
          <KeyLink url={keyUrl} labelKey="noticing.key_new" />
        </div>
      </div>
    );
  }
  if (state === "used_up") {
    const time = resetsAt ? quotaTime(Date.parse(resetsAt), Date.now()) : "";
    return (
      <div className="yui-noticing__notice yui-check__fade" role="status">
        <Icon name="warn" size={18} />
        <div>
          {t(`noticing.${provider}.used_up${on}`, { time })}{" "}
          {provider === "alibaba" ? (
            <KeyLink url={keyUrl} labelKey="noticing.account_open" />
          ) : (
            <Button variant="link" onClick={onOtherKey}>
              {t("noticing.key_other")}
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (state === "unreachable") {
    return (
      <div className="yui-noticing__notice yui-check__fade" role="status">
        <Icon name="warn" size={18} />
        <div>{t(`noticing.unreachable${on}`, { company })}</div>
      </div>
    );
  }
  return state === "unchecked" && remembering ? (
    <p className="yui-noticing__line" role="status">
      {t("noticing.key_unchecked")}
    </p>
  ) : null;
}
