/** What is sent, when and to whom, and what stays: a caution row whose closed title tells the fact. */

import type { DecisionProvider } from "../../../../../settings/noticing/decision-key-settings";
import { DECISION_PROVIDER_INFO } from "../../../../../settings/noticing/decision-providers";
import { CautionRow } from "../../../../../ui/controls/caution-row/caution-row";
import { t } from "../../../../../ui/i18n";

interface StatementProps {
  provider: DecisionProvider;
  titlesReadable: boolean;
  /** The edited character asks at a due check-in too. */
  quiet: boolean;
}

/** Each line states what the code sends or keeps; docs/reference/noticing.md § What is sent names the source of each. */
export function Statement({ provider, titlesReadable, quiet }: StatementProps) {
  const { company } = DECISION_PROVIDER_INFO[provider];
  const apps = titlesReadable ? "" : "_apps";
  return (
    <CautionRow label={t("noticing.caution", { company })}>
      <dl className="yui-noticing__statement">
        <dt>{t("noticing.asks_term")}</dt>
        <dd>{t(quiet ? "noticing.asks_quiet" : "noticing.asks")}</dd>
        <dt>{t("noticing.sends_term")}</dt>
        <dd>
          <ul>
            <li>{t("noticing.sends_time")}</li>
            <li>{t(titlesReadable ? "noticing.sends_windows" : "noticing.sends_apps")}</li>
            <li>{t("noticing.sends_threads")}</li>
            <li>{t("noticing.sends_card")}</li>
          </ul>
        </dd>
        <dt>{t("noticing.not_term")}</dt>
        <dd>{t("noticing.not_sent")}</dd>
        <dt>{t("noticing.use_term", { company })}</dt>
        <dd>{t(`noticing.${provider}.use`)}</dd>
        <dt>{t("noticing.stays_term")}</dt>
        <dd>{t(`noticing.stays${apps}`)}</dd>
        <dt>{t("noticing.agent_term")}</dt>
        <dd>{t(`noticing.agent_gets${apps}`)}</dd>
      </dl>
    </CautionRow>
  );
}
