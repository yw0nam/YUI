/** Wires the pet window's Character menu: the right-click opening its window and the ports its picks run on. */

import type { ConfigStore } from "../../config/store";
import type { WindowActiveHours } from "../../features/active-hours";
import {
  type CharacterMenuHost,
  createCharacterMenuPorts,
  quitApp,
  wireCharacterMenu,
} from "../../features/character-menu";
import type { PlayfulWiring } from "../../features/playful";
import type { wireRelationShift } from "../../features/relation-shift";
import type { StepAsideClient } from "../../features/step-aside";
import type { SettingsBridge } from "../../io/bridge/settings-bridge";
import { windowLabel } from "../../settings/preset/pet-windows";
import type { SettingsStores } from "../../settings/settings-stores";
import type { UnifiedShown } from "../../settings/unified/unified-shown";
import { isTauri } from "../../tauri-env";
import type { TurnNoticeStore } from "../../ui/chips/turn-notice";
import type { RoutedSurfaces } from "../../ui/surfaces/surfaces-router";
import { quickControlsConfigDefaults } from "../settings/config-defaults";

interface Changing {
  subscribe(cb: () => void): () => void;
}

export function wirePetMenu(deps: {
  register: (dispose: () => void) => void;
  stage: HTMLElement;
  surfaces: Pick<RoutedSurfaces, "el" | "isInputOpen" | "summonInput" | "dismissInput" | "popover">;
  unifiedShown: UnifiedShown;
  host: CharacterMenuHost;
  renderer: Parameters<typeof wireCharacterMenu>[0]["renderer"];
  locomotion: Parameters<typeof wireCharacterMenu>[0]["locomotion"];
  config: Pick<ConfigStore, "get">;
  bridge: Pick<SettingsBridge, "emitCharacterMenu" | "onCharacterMenu">;
  activeHours: Pick<WindowActiveHours, "rest" | "subscribeRest">;
  relationShift: Pick<ReturnType<typeof wireRelationShift>, "shown" | "subscribeShown">;
  settings: Pick<
    SettingsStores,
    "restSettings" | "basePaceSettings" | "unifiedChatSwitch" | "endpointsSettings"
  >;
  stepAside: StepAsideClient["stepAside"];
  clickThrough: Parameters<typeof createCharacterMenuPorts>[0]["clickThrough"];
  voiceInputStatus: Parameters<typeof createCharacterMenuPorts>[0]["voiceInputStatus"];
  openSettings: Parameters<typeof createCharacterMenuPorts>[0]["openSettings"];
  vrm: Parameters<typeof createCharacterMenuPorts>[0]["vrm"] & { vrmSelection: Changing };
  speaker: Parameters<typeof createCharacterMenuPorts>[0]["speaker"] & {
    speakerSelection: Changing;
  };
  conversation: Parameters<typeof createCharacterMenuPorts>[0]["conversation"];
  webSocketClient: Parameters<typeof createCharacterMenuPorts>[0]["webSocketClient"];
  threads: Parameters<typeof createCharacterMenuPorts>[0]["threads"];
  stopTurn: () => void;
  clearLocalAccess: () => Promise<void> | void;
  playful: Pick<PlayfulWiring, "handleResisted" | "getResistibleActions" | "quitTake">;
  openThings: Parameters<typeof createCharacterMenuPorts>[0]["openThings"];
  notice: Pick<TurnNoticeStore, "show" | "clear">;
}): void {
  const { boundId } = deps.host;
  const menuWindow =
    boundId === null
      ? ({ label: "main", kind: "main" } as const)
      : ({ label: windowLabel("pet", boundId), kind: "bound" } as const);
  deps.register(
    wireCharacterMenu({
      stage: deps.stage,
      overlay: deps.surfaces.el,
      ...menuWindow,
      name: deps.host.name,
      renderer: deps.renderer,
      locomotion: deps.locomotion,
      hitTest: () => deps.config.get().avatar.hit_test,
      bridge: deps.bridge,
      isTauri,
      onResisted: deps.playful.handleResisted,
      subscribeRest: deps.activeHours.subscribeRest,
      subscribeChoices: (cb) => {
        const offs = [
          deps.vrm.vrmSelection,
          deps.speaker.speakerSelection,
          deps.settings.basePaceSettings,
        ].map((store) => store.subscribe(cb));
        return () => {
          for (const off of offs) off();
        };
      },
      subscribeAttitude: deps.relationShift.subscribeShown,
      subscribeThings: (cb) => {
        const offs = [deps.surfaces.popover?.onBusyChange(cb), deps.unifiedShown.subscribe(cb)];
        return () => {
          for (const off of offs) off?.();
        };
      },
      subscribeHold: deps.playful.quitTake.subscribe,
      onClosed: deps.playful.quitTake.drop,
      ports: createCharacterMenuPorts({
        host: deps.host,
        stores: deps.settings,
        rest: deps.activeHours.rest,
        stepAside: deps.stepAside,
        clickThrough: deps.clickThrough,
        attitude: deps.relationShift.shown,
        surfaces: deps.surfaces,
        things: () => {
          if (deps.unifiedShown.get()) return null;
          return deps.surfaces.popover?.isBusy() ? "busy" : "ready";
        },
        openThings: deps.openThings,
        voiceInputStatus: deps.voiceInputStatus,
        openSettings: deps.openSettings,
        vrm: deps.vrm,
        speaker: deps.speaker,
        conversation: deps.conversation,
        getDefaultChatApi: quickControlsConfigDefaults(deps.config).getDefaultChatApi,
        webSocketClient: deps.webSocketClient,
        threads: deps.threads,
        stopTurn: deps.stopTurn,
        clearLocalAccess: deps.clearLocalAccess,
        getResistibleActions: deps.playful.getResistibleActions,
        quitApp,
        quitTake: deps.playful.quitTake,
        notice: deps.notice,
      }),
    }),
  );
}
