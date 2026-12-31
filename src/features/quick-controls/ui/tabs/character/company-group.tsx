/** Who is with her: the characters on the desktop, how they talk together, and Mood and Relations for all. */

import { t } from "../../../../../ui/i18n";
import type { EditedPreset } from "../../preset/edited-preset";
import { ManageRow } from "../../preset/manage-row";
import { CharactersSection } from "../../together/characters/characters-section";
import { useOpenCharacters } from "../../together/characters/use-open-characters";
import { GroupChatRow } from "../../together/group-chat/group-chat-row";
import { MoodRelationsRow } from "../../together/mood-relations/mood-relations-row";
import type { TabContext } from "../tab-controller";
import { TabGroup } from "../tab-group";

interface CompanyGroupProps {
  ctx: TabContext;
  edited?: EditedPreset;
}

export function CompanyGroup({ ctx, edited }: CompanyGroupProps) {
  const { options: o, log } = ctx;
  const registry = o.presetRegistry;
  const open = useOpenCharacters(o.petWindows);
  const onDesktop = new Set([...(registry ? [registry.get().active] : []), ...open]).size;
  return (
    <TabGroup scope="all" title={t("chars.together")} help={t("chars.help")}>
      <div className="yui-group">
        {registry && o.petWindows ? (
          <CharactersSection
            registry={registry}
            petWindows={o.petWindows}
            boundId={o.boundId ?? null}
            getPersona={o.getPersona}
            log={log}
          />
        ) : null}
        {registry && edited ? (
          <ManageRow
            edited={edited}
            registry={registry}
            petWindows={o.petWindows}
            boundId={o.boundId}
            agentNotifySettings={o.agentNotifySettings}
            agentSettings={o.agentSettings}
            getPersona={o.getPersona}
            removeCardThumbnail={o.removeCardThumbnail}
            pickPhoto={o.pickPresetPhoto}
            log={log}
          />
        ) : null}
        <GroupChatRow
          unified={o.unifiedChatSwitch}
          oneVoice={o.oneVoiceSettings}
          onDesktop={onDesktop}
          log={log}
        />
        <MoodRelationsRow mood={o.moodSwitch} relations={o.relationsSwitch} log={log} />
      </div>
    </TabGroup>
  );
}
