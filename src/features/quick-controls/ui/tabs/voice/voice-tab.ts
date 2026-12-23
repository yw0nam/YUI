/** The Voice tab: the Voice page and the Listening page, whole, then its Advanced fold. */

import { createElement, Fragment } from "react";
import { createListeningPage } from "../../listening/listening-page";
import { routeVoiceDrops } from "../../voice/speaker/voice-drop";
import { createVoicePage } from "../../voice/voice-page";
import { TabAdvanced } from "../tab-advanced";
import { eachController, type TabContext, type TabController } from "../tab-controller";
import { TabGroup } from "../tab-group";

export function createVoiceTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const drops = routeVoiceDrops(
    o.subscribeFileDrop,
    () => ctx.isVoiceTabSelected() && o.canManageVoices(),
  );
  const voice = createVoicePage({
    server: {
      endpointsSettings: o.endpointsSettings,
      ttsKeySettings: o.ttsKeySettings,
      ttsSettings: o.ttsSettings,
      speakerSelection: o.speakerSelection,
      getEndpointDefaults: o.getEndpointDefaults,
      getDefaultVoices: o.getDefaultVoices,
      getEndpoints: o.getEndpoints,
      checkTtsServer: o.checkTtsServer,
      getFetch: o.getFetch,
      openConnection: () => ctx.selectTab("connection"),
    },
    fillerSettings: o.fillerSettings,
    ttsParamsSettings: o.ttsParamsSettings,
    messageWindowSettings: o.messageWindowSettings,
    unifiedShown: o.unifiedShown,
    openTogether: () => ctx.selectTab("character"),
    speakerSelection: o.speakerSelection,
    swapSpeaker: o.swapSpeaker,
    refreshSpeaker: o.refreshSpeaker,
    pickVoiceImport: o.pickVoiceImport,
    dropVoiceImport: o.dropVoiceImport,
    commitVoiceImport: o.commitVoiceImport,
    subscribeFileDrop: drops.voice,
    removeVoice: o.removeVoice,
    canManageVoices: o.canManageVoices,
    canReuploadVoices: o.canReuploadVoices,
    canPasteVoiceId: o.canPasteVoiceId,
    log: ctx.log,
  });
  const listening = createListeningPage({
    showVoiceInput: o.showVoiceInput ?? true,
    pushToTalkRow: o.pushToTalkRow,
    voiceStatus: o.voiceStatus,
    vad: o.vad,
    sttKeySettings: o.sttKeySettings,
    sttServerSettings: o.sttServerSettings,
    getSttServerDefaults: o.getSttServerDefaults,
    getEndpoints: o.getEndpoints,
    checkSttServer: o.checkSttServer,
    readingsSettings: o.readingsSettings,
    bubbleDisplaySettings: o.bubbleDisplaySettings,
    log: ctx.log,
  });
  const pages = [voice, listening];
  return {
    scope: "character",
    view: () =>
      createElement(
        Fragment,
        null,
        createElement(TabGroup, { scope: "character" }, voice.view()),
        createElement(TabGroup, { scope: "all" }, listening.view()),
        createElement(TabAdvanced, null),
      ),
    refresh: () => eachController(pages, "refresh"),
    entered: () => eachController(pages, "entered"),
    close: () => eachController(pages, "close"),
    dispose: () => eachController(pages, "dispose"),
  };
}
