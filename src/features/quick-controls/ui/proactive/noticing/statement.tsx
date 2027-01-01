/** What is sent, when and to whom, and what stays: a caution row whose closed title tells the fact. */

import type { DecisionProvider } from "../../../../../settings/noticing/decision-key-settings";
import { DECISION_PROVIDER_INFO } from "../../../../../settings/noticing/decision-providers";
import { windowPictureState } from "../../../../../settings/noticing/noticing-settings";
import { CautionRow } from "../../../../../ui/controls/caution-row/caution-row";
import { getLocale, t } from "../../../../../ui/i18n";

interface StatementProps {
  provider: DecisionProvider;
  titlesReadable: boolean;
  /** The recent conversation goes too. */
  talk: boolean;
  /** The window-picture switch is on. */
  sendWindowImage: boolean;
  /** Front-window capture works on this OS. */
  supported: boolean;
  /** Seconds on a window before a picture is sent. */
  seconds: number;
}

/** Each line states what the code sends or keeps; docs/reference/noticing.md § What is sent names the source of each. */
export function Statement({
  provider,
  titlesReadable,
  talk,
  sendWindowImage,
  supported,
  seconds,
}: StatementProps) {
  const { company } = DECISION_PROVIDER_INFO[provider];
  const apps = titlesReadable ? "" : "_apps";
  const pic = windowPictureState({ sendWindowImage, supported, titlesReadable }) === "on";
  const ja = getLocale() === "ja";
  const joinEnded = (a: string, b: string): string => (ja ? `${a}${b}` : `${a} ${b}`);
  const joinBare = (a: string, b: string): string => (ja ? `${a}。${b}` : `${a}. ${b}`);

  const baseTitle = t(`noticing.caution${talk ? "_talk" : ""}${apps}`, { company });
  const title = pic ? joinBare(baseTitle, t("noticing.caution_pic_add", { company })) : baseTitle;
  const asks = pic
    ? joinEnded(t("noticing.asks"), t("noticing.asks_pic_add", { seconds }))
    : t("noticing.asks");
  const baseNotSent = t(talk ? "noticing.not_sent_talk" : "noticing.not_sent");
  const notSent = pic ? joinBare(baseNotSent, t("noticing.not_sent_pic_add")) : baseNotSent;
  const baseStays = t(`noticing.stays${apps}`);
  const stays = pic ? joinEnded(baseStays, t("noticing.stays_pic_add", { company })) : baseStays;
  const baseAgent = t(`noticing.agent_gets${apps}`);
  const agentGets = pic ? joinEnded(baseAgent, t("noticing.agent_gets_pic_add")) : baseAgent;

  return (
    <CautionRow label={title}>
      <dl className="yui-noticing__statement">
        <dt>{t("noticing.asks_term")}</dt>
        <dd>{asks}</dd>
        <dt>{t("noticing.sends_term")}</dt>
        <dd>
          <ul>
            <li>{t("noticing.sends_time")}</li>
            <li>{t(titlesReadable ? "noticing.sends_windows" : "noticing.sends_apps")}</li>
            {pic ? <li>{t("noticing.sends_pic", { seconds })}</li> : null}
            <li>{t("noticing.sends_threads")}</li>
            <li>{t("noticing.sends_card")}</li>
            {talk ? <li>{t("noticing.sends_talk")}</li> : null}
          </ul>
        </dd>
        <dt>{t("noticing.not_term")}</dt>
        <dd>{notSent}</dd>
        <dt>{t("noticing.use_term", { company })}</dt>
        <dd>{t(`noticing.${provider}.use`)}</dd>
        <dt>{t("noticing.stays_term")}</dt>
        <dd>{stays}</dd>
        <dt>{t("noticing.agent_term")}</dt>
        <dd>{agentGets}</dd>
      </dl>
    </CautionRow>
  );
}
