/** The edited character's name over the panels: each page's scope line and the rail's character heading. */

import type { Card, PersonaConfig } from "../../../config/validators/persona/types";
import type { createAgentSettings } from "../../../settings/backend/agent-settings";
import { isCharacterPage } from "../../../settings/panels/settings-pages";
import { presetEntryFor } from "../../../settings/preset/active-preset";
import { t } from "../../i18n";
import { presetDisplayName } from "../../preset-display-name";
import { useNotify } from "../../use-snapshot/use-notify";
import type { EditedPreset } from "./edited-preset";

type AgentSub = Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;

/** The edited character's display name, rendered again on each change of it. */
export function useEditedName(
  edited: EditedPreset,
  opts?: { card?: Pick<Card, "name"> | null; persona?: PersonaConfig; agentSettings?: AgentSub },
): string {
  useNotify(edited.subscribe);
  useNotify(opts?.agentSettings?.subscribe);
  const card = opts?.agentSettings ? opts.agentSettings.current().card : opts?.card;
  const hasCard = Boolean(opts?.agentSettings) || (opts !== undefined && "card" in opts);
  return presetDisplayName(presetEntryFor(edited.get(), edited.shownId), {
    ...(hasCard ? { card } : {}),
    persona: opts?.persona,
  });
}

/** The line above a page's title: only the edited character, or every character. */
export function ScopeLine({
  page,
  edited,
  agentSettings,
  persona,
}: {
  page: string;
  edited: EditedPreset;
  agentSettings?: AgentSub;
  persona?: PersonaConfig;
}) {
  const name = useEditedName(edited, { agentSettings, persona });
  return (
    <p className="yui-tabpanel__scope" data-scope-tab={page}>
      {isCharacterPage(page) ? t("scope.only", { name }) : t("scope.every")}
    </p>
  );
}

export function CharacterHeadingText({
  edited,
  agentSettings,
  persona,
}: {
  edited: EditedPreset;
  agentSettings?: AgentSub;
  persona?: PersonaConfig;
}) {
  return useEditedName(edited, { agentSettings, persona });
}
