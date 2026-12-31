/** The Character tab's view: its two groups, then Advanced; drawn again when a store its rows read changes. */

import type { SubscribeFileDrop } from "../../../../../io/window/file-drop/file-drop";
import { subscribe as subscribeLocale } from "../../../../../ui/i18n";
import { useNotify } from "../../../../../ui/use-snapshot/use-notify";
import type { RelationsPort } from "../../body/relations/relations-port";
import { cardEdit } from "../../persona/card/card-edit";
import type { CardIo } from "../../persona/card/card-io";
import { ImportNotice } from "../../persona/card/import-notice";
import { useCardDrop } from "../../persona/card/use-card-drop";
import type { EditedPreset } from "../../preset/edited-preset";
import { TabAdvanced } from "../tab-advanced";
import type { TabContext } from "../tab-controller";
import { CharacterAdvanced } from "./character-advanced";
import { CompanyGroup } from "./company-group";
import type { MessageWindowRow } from "./message-window";
import { PersonGroup } from "./person-group";

interface CharacterViewProps {
  ctx: TabContext;
  io: CardIo;
  cardDrops?: SubscribeFileDrop;
  edited?: EditedPreset;
  relations?: RelationsPort;
  messageWindow?: MessageWindowRow;
  /** Moves when the panel opens; the model list reads its store again and an armed remove drops. */
  revision: number;
}

export function CharacterView({
  ctx,
  io,
  cardDrops,
  edited,
  relations,
  messageWindow,
  revision,
}: CharacterViewProps) {
  const o = ctx.options;
  useNotify(o.agentSettings.subscribe);
  useNotify(o.endpointsSettings.subscribe);
  useNotify(o.presetRegistry?.subscribe);
  useNotify(subscribeLocale);
  useCardDrop({ host: ctx.dropHost, subscribe: cardDrops, io, log: ctx.log });
  const edit = cardEdit({
    agentSettings: o.agentSettings,
    getPersona: o.getPersona,
    isWebSocketMode: ctx.isWebSocketMode,
  });
  return (
    // One box, so the groups keep the spacing of their own headings.
    <div>
      <ImportNotice />
      <PersonGroup ctx={ctx} edit={edit} relations={relations} revision={revision} />
      <CompanyGroup ctx={ctx} edited={edited} />
      <TabAdvanced>
        <CharacterAdvanced ctx={ctx} edit={edit} io={io} messageWindow={messageWindow} />
      </TabAdvanced>
    </div>
  );
}
