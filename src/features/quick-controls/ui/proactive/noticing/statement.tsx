/** What is sent, to whom, and what stays: true for the picked company, the conversation switch and the titles she can read. */

import type { DecisionProvider } from "../../../../../settings/noticing/decision-key-settings";
import { t } from "../../../../../ui/i18n";
import { PROVIDER_INFO } from "./providers";

interface StatementProps {
  provider: DecisionProvider;
  sendsConversation: boolean;
  titlesReadable: boolean;
}

export function Statement({ provider, sendsConversation, titlesReadable }: StatementProps) {
  return (
    <div className="yui-noticing__statement" aria-live="polite">
      <p>{t("noticing.when", { company: PROVIDER_INFO[provider].company })}</p>
      <ul>
        <li>{t(titlesReadable ? "noticing.sends_windows" : "noticing.sends_apps")}</li>
        <li>{t("noticing.sends_threads")}</li>
        <li>{t("noticing.sends_card")}</li>
        {sendsConversation ? (
          <li className="yui-noticing__added">{t("noticing.sends_conversation")}</li>
        ) : null}
      </ul>
      <p>
        {sendsConversation ? null : `${t("noticing.conversation_kept")} `}
        {t(`noticing.${provider}.use`)}
      </p>
      <p>{t("noticing.stays")}</p>
    </div>
  );
}
