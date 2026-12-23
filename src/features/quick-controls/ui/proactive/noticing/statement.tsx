/** What is sent, to whom, and what stays: true for the picked company and the titles she can read. */

import type { DecisionProvider } from "../../../../../settings/noticing/decision-key-settings";
import { t } from "../../../../../ui/i18n";
import { PROVIDER_INFO } from "./providers";

interface StatementProps {
  provider: DecisionProvider;
  titlesReadable: boolean;
}

export function Statement({ provider, titlesReadable }: StatementProps) {
  return (
    <div className="yui-noticing__statement" aria-live="polite">
      <p>{t("noticing.when", { company: PROVIDER_INFO[provider].company })}</p>
      <ul>
        <li>{t(titlesReadable ? "noticing.sends_windows" : "noticing.sends_apps")}</li>
        <li>{t("noticing.sends_threads")}</li>
        <li>{t("noticing.sends_card")}</li>
      </ul>
      <p>{t(`noticing.${provider}.use`)}</p>
      <p>{t("noticing.stays")}</p>
    </div>
  );
}
