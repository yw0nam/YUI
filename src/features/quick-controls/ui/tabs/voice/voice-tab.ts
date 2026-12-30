/** The Voice tab: her voice and the listening rows on the main part, the servers and tuning in Advanced. */

import { createElement, createRef } from "react";
import type { SttRowDeps, SttRowHandle } from "../../listening/stt-server/stt-row";
import { createPageRevision, pageStack } from "../../page-view";
import type { SwitchRowStore } from "../../switches/store-switch-row";
import { createFillerPreviewController } from "../../voice/filler/filler-preview";
import type { VoiceServerDeps, VoiceServerHandle } from "../../voice/server/voice-server-row";
import { createAudition } from "../../voice/speaker/audition";
import type { SpeakerSectionProps } from "../../voice/speaker/speaker-section";
import { routeVoiceDrops } from "../../voice/speaker/voice-drop";
import type { TabContext, TabController } from "../tab-controller";
import { VoiceTabView } from "./voice-tab-view";

export function createVoiceTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const drops = routeVoiceDrops(
    o.subscribeFileDrop,
    () => ctx.isVoiceTabSelected() && o.canManageVoices(),
  );
  const audition = createAudition();
  const fillerPreview = createFillerPreviewController({
    port: o.fillerPreview,
    voiceOutput: o.voiceOutput,
  });
  const revision = createPageRevision();
  const serverHandle = createRef<VoiceServerHandle>();
  const sttHandle = createRef<SttRowHandle>();

  const voiceInput: SwitchRowStore = {
    get: () => ({ enabled: o.voiceStatus.get().state !== "idle" }),
    setEnabled: (on) => o.voiceStatus.set(on ? "listening" : "idle"),
    subscribe: o.voiceStatus.subscribe,
  };
  const bargeIn: SwitchRowStore = {
    get: () => ({ enabled: o.vad.current().bargeIn }),
    setEnabled: o.vad.setBargeIn,
    subscribe: o.vad.subscribe,
  };

  const server: VoiceServerDeps = {
    endpointsSettings: o.endpointsSettings,
    ttsKeySettings: o.ttsKeySettings,
    voiceOutput: o.voiceOutput,
    speakerSelection: o.speakerSelection,
    getEndpointDefaults: o.getEndpointDefaults,
    getDefaultVoices: o.getDefaultVoices,
    getEndpoints: o.getEndpoints,
    checkTtsServer: o.checkTtsServer,
    getFetch: o.getFetch,
    openConnection: () => ctx.selectTab("connection"),
    log: ctx.log,
  };
  const speaker: Omit<SpeakerSectionProps, "revision"> = {
    speakerSelection: o.speakerSelection,
    swapSpeaker: o.swapSpeaker,
    refreshSpeaker: o.refreshSpeaker,
    pickVoiceImport: o.pickVoiceImport,
    dropVoiceImport: o.dropVoiceImport,
    commitVoiceImport: o.commitVoiceImport,
    removeVoice: o.removeVoice,
    canManageVoices: o.canManageVoices,
    canReuploadVoices: o.canReuploadVoices,
    canPasteVoiceId: o.canPasteVoiceId,
    log: ctx.log,
    subscribeFileDrop: drops.voice,
    audition,
  };
  const stt: SttRowDeps = {
    sttServerSettings: o.sttServerSettings,
    sttKeySettings: o.sttKeySettings,
    getSttServerDefaults: o.getSttServerDefaults,
    getEndpoints: o.getEndpoints,
    checkSttServer: o.checkSttServer,
    log: ctx.log,
  };

  const views = [serverHandle, sttHandle];
  return {
    scope: "character",
    view: () =>
      pageStack(
        (n) =>
          createElement(VoiceTabView, {
            server,
            serverHandle,
            speaker,
            fillerSettings: o.fillerSettings,
            getFillerConfig: o.getFillerConfig,
            fillerPreview,
            ttsParamsSettings: o.ttsParamsSettings,
            stt,
            sttHandle,
            vad: o.vad,
            readingsSettings: o.readingsSettings,
            voiceInput,
            bargeIn,
            showVoiceInput: o.showVoiceInput ?? true,
            pushToTalkRow: o.pushToTalkRow,
            revision: n,
          }),
        { revision },
      ),
    refresh: () => revision.bump(),
    entered: () => {
      for (const handle of views) handle.current?.entered();
    },
    left: () => {
      audition.stop();
      fillerPreview.stop();
    },
    close: () => {
      for (const handle of views) handle.current?.commit();
      audition.stop();
      fillerPreview.stop();
    },
    dispose: () => {
      audition.stop();
      fillerPreview.dispose();
    },
  };
}
