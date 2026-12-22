/** The pet window's chips: the Threads chip and reactions, the WebSocket mode and delegation chip, the release notice, the chip column and its side. */
import type { CharacterAvailability } from "../../ambient/availability/character-availability";
import type { ConfigStore } from "../../config/store";
import type { EndpointsConfig } from "../../contract";
import type { EffectiveHold } from "../../features/step-aside";
import {
  type ThreadReactionDeps,
  wireThreadReactions,
  wireThreadsChip,
} from "../../features/threads";
import type { DelegationsStore } from "../../io/bridge/delegations/delegations-store";
import type { WebSocketClient } from "../../io/chat/websocket/websocket-client";
import type { TerminalClient } from "../../io/terminal/terminal-client";
import type { ThreadsClient } from "../../io/threads/threads-client";
import type { SpeechPlayback } from "../../io/voice/tts/speech-playback";
import { listenCurrentWindowBlur } from "../../io/window/current-window";
import type { ThreadsWindowController } from "../../io/window/openers/threads-window";
import type { Renderer } from "../../renderer";
import { chatPresetOf } from "../../settings/backend/chat-provider-presets";
import type { DelegationChipSettingsStore } from "../../settings/panels/delegation-chip-settings";
import type { MessageWindowMode } from "../../settings/panels/message-window-settings";
import type { SettingsPage } from "../../settings/panels/settings-pages";
import type { SettingsStores } from "../../settings/settings-stores";
import type { TurnNoticeStore } from "../../ui/chips/turn-notice";
import { attachChipColumn } from "../../ui/surfaces/chip-column";
import { wireChipColumnSide } from "../../ui/surfaces/chip-column-side";
import type { RoutedSurfaces } from "../../ui/surfaces/surfaces-router";
import type { wireLocomotion } from "../stage/wire-locomotion";
import {
  createDelegationChipMount,
  messageWindowSuppression,
} from "../turn/websocket/delegation-chip-mount";
import { wireReleaseNotice } from "../turn/websocket/wire-release-notice";
import { wireWebSocketMode } from "../turn/websocket/wire-websocket";

export function wirePetChips(deps: {
  bound: boolean;
  threads: ThreadsClient | null;
  terminal: TerminalClient | null;
  threadsWindow: ThreadsWindowController | null;
  surfaces: Pick<RoutedSurfaces, "el" | "chipColumn">;
  statusLabelEl: HTMLElement;
  getMode: () => MessageWindowMode;
  subscribeMode: (cb: () => void) => () => void;
  chipFold: DelegationChipSettingsStore;
  hold: EffectiveHold;
  availability: CharacterAvailability;
  speechPlayback: Pick<SpeechPlayback, "speakAsideAndWait">;
  locomotion: Pick<ReturnType<typeof wireLocomotion>, "getAvatarExecutor" | "armedSit">;
  threadTurn: ThreadReactionDeps["turn"];
  renderer: Pick<Renderer, "showFace" | "land">;
  settings: Pick<
    SettingsStores,
    | "threadReactionsSettings"
    | "threadReactionThresholdsSettings"
    | "presenceSettings"
    | "fillerSettings"
    | "endpointsSettings"
    | "chatKeySettings"
    | "dominantHandSettings"
  >;
  config: Pick<ConfigStore, "get">;
  socket: WebSocketClient;
  delegations: DelegationsStore;
  getEndpoints: () => Pick<EndpointsConfig, "chat_api" | "chat_base_url">;
  releaseNotice: Pick<TurnNoticeStore, "show" | "clear">;
  openSettings: (page?: SettingsPage) => void;
  register: (teardown: () => void) => void;
}): void {
  const { register } = deps;
  // After the signal chips, before the delegation chip.
  const threadsChip = wireThreadsChip({
    client: deps.threads,
    terminal: deps.terminal,
    threadsWindow: deps.threadsWindow,
    mount: deps.surfaces.chipColumn,
    collapsed: deps.chipFold,
    isDndOn: () => deps.hold.held(),
  });
  register(threadsChip.dispose);
  register(
    wireThreadReactions({
      threads: deps.threads,
      threadsWindow: deps.threadsWindow,
      slotRect: threadsChip.slotRect,
      chipTaps: threadsChip.onTap,
      availability: deps.availability,
      speechPlayback: deps.speechPlayback,
      locomotion: deps.locomotion,
      renderer: deps.renderer,
      settings: deps.settings,
      hold: deps.hold,
      config: deps.config,
      threadTurn: deps.threadTurn,
    }),
  );
  register(
    wireWebSocketMode({
      socket: deps.socket,
      chip: createDelegationChipMount({
        mount: deps.surfaces.chipColumn,
        collapsed: deps.chipFold,
        store: deps.delegations,
        webSocketState: deps.socket,
        onOpenSettings: () => deps.openSettings("conn"),
        suppression: messageWindowSuppression({
          getMode: deps.getMode,
          subscribe: deps.subscribeMode,
        }),
      }),
      getEndpoints: deps.getEndpoints,
      endpointsSettings: deps.settings.endpointsSettings,
      chatKeySettings: deps.settings.chatKeySettings,
    }),
  );
  if (!deps.bound) {
    register(
      wireReleaseNotice({
        socket: deps.socket,
        appVersion: () => __APP_VERSION__,
        presetName: (baseUrl) => chatPresetOf("websocket", baseUrl)?.name,
        notice: deps.releaseNotice,
        openConnection: () => deps.openSettings("conn"),
      }),
    );
  }
  register(
    attachChipColumn(deps.surfaces.el, {
      statusLabel: deps.statusLabelEl,
      onWindowBlur: listenCurrentWindowBlur,
    }),
  );
  register(
    wireChipColumnSide({
      column: deps.surfaces.chipColumn,
      hand: deps.settings.dominantHandSettings,
    }),
  );
}
