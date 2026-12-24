/** What keeps noticing from its work now, in one line with its fix: the notebook and its menu both tell it. */

import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { DecisionProvider } from "../../../settings/noticing/decision-key-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import { t } from "../../../ui/i18n";

export type TroubleKind =
  | "agent"
  | "record"
  | "titles"
  | "refused"
  | "unchecked"
  | "used_up"
  | "unreachable";

export interface Trouble {
  kind: TroubleKind;
  text: string;
  fix?: string;
  /** She cannot work until the user acts. */
  danger: boolean;
  /** The next moment asks again by itself, so the notebook stays as it is. */
  passing: boolean;
}

const COMPANY: Record<DecisionProvider, string> = { google: "Google", alibaba: "Alibaba Cloud" };

function kindOf(
  { provider, accepted }: NoticingSettings,
  health: Readonly<DecisionHealth>,
  titlesReadable: boolean,
  recordOn: boolean,
  agentConnected: boolean,
  now: number,
): TroubleKind | null {
  if (!agentConnected) return "agent";
  if (!recordOn) return "record";
  if (!titlesReadable) return "titles";
  if (health.kind === "refused") return "refused";
  if (!accepted[provider]) return "unchecked";
  if (health.kind === "ok") return null;
  const opened = health.resetsAt !== undefined && now >= Date.parse(health.resetsAt);
  return opened ? null : health.kind;
}

const TEXTS: Record<
  TroubleKind,
  (provider: DecisionProvider) => [text: string, fix?: string]
> = {
  agent: () => [t("noticing.trouble_agent"), t("noticing.fix_agent")],
  record: () => [t("noticing.trouble_record")],
  titles: () => [t("noticing.trouble_titles"), t("capture.action_screen_settings")],
  refused: (provider) => [
    t("noticing.trouble_refused", { company: COMPANY[provider] }),
    t("noticing.fix_refused"),
  ],
  unchecked: () => [t("noticing.trouble_unchecked"), t("noticing.fix_unchecked")],
  used_up: (provider) => [
    t(`noticing.${provider}.trouble_used_up`),
    t(provider === "alibaba" ? "noticing.account_open" : "noticing.key_other"),
  ],
  unreachable: (provider) => [
    t("noticing.trouble_unreachable", { company: COMPANY[provider] }),
    t("noticing.check_again"),
  ],
};

/** Null while noticing is off or paused, or nothing is wrong. */
export function readTrouble(input: {
  settings: NoticingSettings;
  health: Readonly<DecisionHealth>;
  titlesReadable: boolean;
  recordOn: boolean;
  agentConnected: boolean;
  now: number;
}): Trouble | null {
  const { settings } = input;
  if (!settings.enabled || settings.paused) return null;
  const kind = kindOf(
    settings,
    input.health,
    input.titlesReadable,
    input.recordOn,
    input.agentConnected,
    input.now,
  );
  if (!kind) return null;
  const [text, fix] = TEXTS[kind](settings.provider);
  const passing = kind === "unreachable";
  return {
    kind,
    text,
    ...(fix === undefined ? {} : { fix }),
    danger: !passing && kind !== "used_up",
    passing,
  };
}
