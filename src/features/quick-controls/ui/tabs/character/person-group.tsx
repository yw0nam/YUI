/** Who the edited character is: her name, look, personality and how she feels. */

import { cardName } from "../../../../../io/chat/card/resolve-card";
import { getLocale, t } from "../../../../../ui/i18n";
import { FeelingRow } from "../../body/relations/feeling-row";
import type { RelationsPort } from "../../body/relations/relations-port";
import { LookRow } from "../../body/vrm/look-row";
import { CARD_GUIDE_URL } from "../../constants";
import type { CardEdit } from "../../persona/card/card-edit";
import { presetEntry } from "../../persona/card/card-entry";
import { NameRow } from "../../persona/card/name-row";
import { PersonalityRow } from "../../persona/card/personality-row";
import type { TabContext } from "../tab-controller";
import { TabGroup } from "../tab-group";
import { useTabScope } from "../use-tab-scope";

interface PersonGroupProps {
  ctx: TabContext;
  edit: CardEdit;
  relations?: RelationsPort;
  revision: number;
}

export function PersonGroup({ ctx, edit, relations, revision }: PersonGroupProps) {
  const { options: o, log } = ctx;
  const charName = cardName(edit.card, presetEntry());
  const userName =
    o.userNameSettings.current().name || o.getPersona?.()?.user_fallback[getLocale()] || "";
  const { name = t("chars.section") } = useTabScope();
  return (
    <TabGroup
      scope="character"
      title={name}
      help={
        <>
          {relations ? `${t("relations.note")} ` : null}
          <a
            className="yui-link yui-card__help"
            href={CARD_GUIDE_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("card.guide")}
          </a>
        </>
      }
    >
      <div className="yui-group">
        <NameRow edit={edit} registry={o.presetRegistry} />
        <LookRow
          vrmSelection={o.vrmSelection}
          swapVrm={o.swapVrm}
          importVrm={o.importVrm}
          removeUserVrm={o.removeUserVrm}
          log={log}
          revision={revision}
        />
        <PersonalityRow
          edit={edit}
          sent={o.agentSettings.current().send_card}
          names={{ charName, userName }}
          onReset={() => {
            o.agentSettings.resetCard();
            log.info("card_reset");
          }}
        />
        {relations ? <FeelingRow {...relations} /> : null}
      </div>
    </TabGroup>
  );
}
