/** The Character tab: who she is, who is with her, then the rare rows; holds the card's file actions. */

import { createElement } from "react";
import { presetIdForWindow } from "../../../../../settings/preset/active-preset";
import { createRelationsPort } from "../../body/relations/relations-port";
import { createPageRevision } from "../../page-view";
import { currentCard, presetEntry } from "../../persona/card/card-entry";
import { createCardIo } from "../../persona/card/card-io";
import { createEditedPreset } from "../../preset/edited-preset";
import { routeVoiceDrops } from "../../voice/speaker/voice-drop";
import type { TabContext, TabController } from "../tab-controller";
import { CharacterView } from "./character-view";
import { createMessageWindowRow } from "./message-window";

export function createCharacterTab(ctx: TabContext): TabController {
  const { options: o, log } = ctx;
  const registry = o.presetRegistry;
  const props = {
    ctx,
    io: createCardIo({
      ports: o,
      currentCard: () => currentCard(o.agentSettings, o.getPersona),
      entry: presetEntry,
      filler: () => {
        const s = o.fillerSettings.get();
        return { pools: s.customPools, emotions: s.customEmotions };
      },
      activeHoursSpans: () => o.activeHoursSettings?.get().spans ?? null,
      log,
    }),
    // An audio file dropped on the Voice tab goes to its speaker list, every other drop to the card.
    cardDrops: routeVoiceDrops(
      o.subscribeFileDrop,
      () => ctx.isVoiceTabSelected() && o.canManageVoices(),
    ).card,
    // The panel's own strip hands the window on when the edited character leaves.
    edited: registry && createEditedPreset(registry, presetIdForWindow(), () => {}),
    relations:
      o.relationsStore && registry
        ? createRelationsPort({
            store: o.relationsStore,
            relationsSwitch: o.relationsSwitch,
            self: presetIdForWindow(),
            presets: () => registry.get().list,
            getPersona: o.getPersona,
            preview: o.onRelationPreview,
            log,
          })
        : undefined,
    messageWindow: createMessageWindowRow(o.messageWindowSettings, o.unifiedShown),
  };
  const revision = createPageRevision();
  return {
    scope: "character",
    view: () => revision.view((n) => createElement(CharacterView, { ...props, revision: n })),
    refresh: revision.bump,
  };
}
