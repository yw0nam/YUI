/** The Character tab: the Body, Persona and Together pages, whole, then its Advanced fold. */

import { createElement, Fragment } from "react";
import { presetIdForWindow } from "../../../../../settings/preset/active-preset";
import { createBodyPage } from "../../body/body-page";
import { createPersonaPage } from "../../persona/persona-page";
import { createTogetherPage } from "../../together/together-page";
import { routeVoiceDrops } from "../../voice/speaker/voice-drop";
import { TabAdvanced } from "../tab-advanced";
import { eachController, type TabContext, type TabController } from "../tab-controller";
import { TabGroup } from "../tab-group";

export function createCharacterTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const drops = routeVoiceDrops(
    o.subscribeFileDrop,
    () => ctx.isVoiceTabSelected() && o.canManageVoices(),
  );
  const body = createBodyPage({
    vrmSelection: o.vrmSelection,
    swapVrm: o.swapVrm,
    importVrm: o.importVrm,
    removeUserVrm: o.removeUserVrm,
    motionsSection: o.motionsSection,
    log: ctx.log,
    dominantHand: o.dominantHandSettings,
    onResetView: o.onResetViewpoint,
    relations:
      o.relationsStore && o.relationsSwitch && o.presetRegistry
        ? {
            store: o.relationsStore,
            relationsSwitch: o.relationsSwitch,
            self: presetIdForWindow(),
            presets: () => o.presetRegistry!.get().list,
            getPersona: o.getPersona,
            preview: o.onRelationPreview,
          }
        : undefined,
  });
  const persona = createPersonaPage({
    dropHost: ctx.dropHost,
    activeHoursSettings: o.activeHoursSettings,
    agentSettings: o.agentSettings,
    endpointsSettings: o.endpointsSettings,
    fillerSettings: o.fillerSettings,
    registry: o.presetRegistry,
    getPersona: o.getPersona,
    isWebSocketMode: ctx.isWebSocketMode,
    vrmSelection: o.vrmSelection,
    speakerSelection: o.speakerSelection,
    importPreset: o.importPreset,
    importDroppedPreset: o.importDroppedPreset,
    importBusy: o.importBusy,
    exportPresetFile: o.exportPresetFile,
    exportCardPng: o.exportCardPng,
    inspectPresetVrm: o.inspectPresetVrm,
    subscribeFileDrop: drops.card,
    openProactive: () => ctx.selectTab("talk"),
    log: ctx.log,
  });
  const together = createTogetherPage({
    unifiedChatSwitch: o.unifiedChatSwitch,
    oneVoiceSettings: o.oneVoiceSettings,
    relationsSwitch: o.relationsSwitch,
    moodSwitch: o.moodSwitch,
    rateLimitSettings: o.rateLimitSettings,
    getRateLimitDefaults: o.getRateLimitDefaults,
    registry: o.presetRegistry,
    petWindows: o.petWindows,
    boundId: o.boundId,
    getPersona: o.getPersona,
    log: ctx.log,
  });
  const pages = [body, persona, together];
  return {
    scope: "character",
    view: () =>
      createElement(
        Fragment,
        null,
        createElement(TabGroup, { scope: "character" }, body.view()),
        createElement(TabGroup, { scope: "character" }, persona.view()),
        createElement(TabGroup, { scope: "all" }, together.view()),
        createElement(TabAdvanced, null),
      ),
    refresh: () => eachController(pages, "refresh"),
    entered: () => eachController(pages, "entered"),
    close: () => eachController(pages, "close"),
    dispose: () => eachController(pages, "dispose"),
  };
}
