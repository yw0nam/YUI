/** What keeps noticing from its work now, in one line with its fix: the notebook and its menu both tell it. */

import {
  type DecisionHealth,
  effectiveHealth,
} from "../../../settings/noticing/decision-health-settings";
import type { DecisionProvider } from "../../../settings/noticing/decision-key-settings";
import { DECISION_PROVIDER_INFO } from "../../../settings/noticing/decision-providers";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import {
  type BlockedTroubleKind,
  firstBlockedTrouble,
} from "../../../settings/noticing/trouble-order";
import { t } from "../../../ui/i18n";

export type TroubleKind = BlockedTroubleKind | "refused" | "unchecked" | "used_up" | "unreachable";

export interface Trouble {
  kind: TroubleKind;
  text: string;
  fix?: string;
  /** What still works, or the next step where there is no fix button. */
  rest?: string;
  /** She cannot work until the user acts. */
  danger: boolean;
  /** The next moment asks again by itself, so the notebook stays as it is. */
  passing: boolean;
}

function kindOf(
  { provider, accepted }: NoticingSettings,
  health: Readonly<DecisionHealth>,
  titlesReadable: boolean,
  recordOn: boolean,
  agentConnected: boolean,
  now: number,
): TroubleKind | null {
  const blocked = firstBlockedTrouble({ agentConnected, recordOn, titlesReadable });
  if (blocked) return blocked;
  if (health.kind === "refused") return "refused";
  if (!accepted[provider]) return "unchecked";
  const effective = effectiveHealth(health, now);
  return effective.kind === "ok" ? null : effective.kind;
}

const TEXTS: Record<
  TroubleKind,
  (provider: DecisionProvider) => [text: string, fix?: string, rest?: string]
> = {
  agent: () => [t("noticing.trouble_agent"), t("noticing.fix_agent")],
  record: () => [t("noticing.trouble_record"), undefined, t("noticing.rest_record")],
  titles: () => [t("noticing.trouble_titles"), t("capture.action_screen_settings")],
  refused: (provider) => [
    t("noticing.trouble_refused", { company: DECISION_PROVIDER_INFO[provider].company }),
    t("noticing.fix_refused"),
  ],
  unchecked: () => [t("noticing.trouble_unchecked"), t("noticing.fix_unchecked")],
  used_up: (provider) => [
    t(`noticing.${provider}.trouble_used_up`),
    t(provider === "alibaba" ? "noticing.account_open" : "noticing.key_other"),
  ],
  unreachable: (provider) => [
    t("noticing.trouble_unreachable", { company: DECISION_PROVIDER_INFO[provider].company }),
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
  const [text, fix, rest] = TEXTS[kind](settings.provider);
  const passing = kind === "unreachable";
  return {
    kind,
    text,
    ...(fix === undefined ? {} : { fix }),
    ...(rest === undefined ? {} : { rest }),
    danger: !passing && kind !== "used_up",
    passing,
  };
}
