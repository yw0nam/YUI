/** The Character tab's rare rows: the rest of the card, her hand and view, the detached bubble, and her motions. */

import { cardName } from "../../../../../io/chat/card/resolve-card";
import { t } from "../../../../../ui/i18n";
import { DominantHandRow } from "../../body/hand/dominant-hand-row";
import { ViewpointRow } from "../../body/viewpoint/viewpoint-row";
import type { CardEdit } from "../../persona/card/card-edit";
import { presetEntry } from "../../persona/card/card-entry";
import { CardFileRow } from "../../persona/card/card-file-row";
import type { CardIo } from "../../persona/card/card-io";
import { ExamplesRow } from "../../persona/card/examples-row";
import { GreetingsRow } from "../../persona/card/greetings-row";
import { SendCardRow } from "../../persona/card/send-card-row";
import { StoreSwitchRow } from "../../switches/store-switch-row";
import type { TabContext } from "../tab-controller";
import { TabGroup } from "../tab-group";
import { useTabScope } from "../use-tab-scope";
import type { MessageWindowRow } from "./message-window";

interface CharacterAdvancedProps {
  ctx: TabContext;
  edit: CardEdit;
  io: CardIo;
  /** Absent where there is no second window to detach into. */
  messageWindow?: MessageWindowRow;
}

export function CharacterAdvanced({ ctx, edit, io, messageWindow }: CharacterAdvancedProps) {
  const { options: o, log } = ctx;
  const { name = t("chars.section") } = useTabScope();
  return (
    <>
      <TabGroup
        scope="character"
        title={t("card.details", { name })}
        help={
          <>
            {t("card.macros")} {o.motionsSection ? t("motions.agent_sub") : null}
          </>
        }
      >
        <div className="yui-group">
          <SendCardRow agentSettings={o.agentSettings} locked={edit.locked} log={log} />
          <GreetingsRow edit={edit} />
          <ExamplesRow edit={edit} />
          <CardFileRow
            io={io}
            importBusy={o.importBusy}
            cardLabel={cardName(edit.card, presetEntry())}
            vrmSelection={o.vrmSelection}
            speakerSelection={o.speakerSelection}
            inspectPresetVrm={o.inspectPresetVrm}
            log={log}
          />
          {o.dominantHandSettings ? (
            <DominantHandRow dominantHand={o.dominantHandSettings} log={log} />
          ) : null}
          {o.onResetViewpoint ? <ViewpointRow onReset={o.onResetViewpoint} log={log} /> : null}
          {messageWindow ? (
            <StoreSwitchRow
              className="yui-message-window-switch"
              labelKey="message_window.label"
              ariaKey="message_window.label"
              store={messageWindow.store}
              lock={messageWindow.lock}
              logKey="message_window_toggle"
              log={log}
            />
          ) : null}
        </div>
      </TabGroup>
      {o.motionsSection?.()}
    </>
  );
}
