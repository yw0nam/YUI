/** Wires the pet window's WebSocket mode, its delegation chip and, in main only, the release notice. */

import type { EndpointsConfig } from "../../../contract";
import type { DelegationsStore } from "../../../io/bridge/delegations/delegations-store";
import type { WebSocketClient } from "../../../io/chat/websocket/websocket-client";
import { chatPresetOf } from "../../../settings/backend/chat-provider-presets";
import type { DelegationChipSettingsStore } from "../../../settings/panels/delegation-chip-settings";
import type { MessageWindowMode } from "../../../settings/panels/message-window-settings";
import type { SettingsTab } from "../../../settings/panels/settings-tabs";
import type { SettingsStores } from "../../../settings/settings-stores";
import type { TurnNoticeStore } from "../../../ui/chips/turn-notice";
import { createDelegationChipMount, messageWindowSuppression } from "./delegation-chip-mount";
import { wireReleaseNotice } from "./wire-release-notice";
import { wireWebSocketMode } from "./wire-websocket";

export function wirePetWebSocket(deps: {
  bound: boolean;
  socket: WebSocketClient;
  delegations: DelegationsStore;
  chipColumn: HTMLElement;
  chipFold: DelegationChipSettingsStore;
  getMode: () => MessageWindowMode;
  subscribeMode: (cb: () => void) => () => void;
  settings: Pick<SettingsStores, "endpointsSettings" | "chatKeySettings">;
  getEndpoints: () => Pick<EndpointsConfig, "chat_api" | "chat_base_url">;
  releaseNotice: Pick<TurnNoticeStore, "show" | "clear">;
  openSettings: (page?: SettingsTab) => void;
  register: (dispose: () => void) => void;
}): void {
  const { register } = deps;
  register(
    wireWebSocketMode({
      socket: deps.socket,
      chip: createDelegationChipMount({
        mount: deps.chipColumn,
        collapsed: deps.chipFold,
        store: deps.delegations,
        webSocketState: deps.socket,
        onOpenSettings: () => deps.openSettings("connection"),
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
        openConnection: () => deps.openSettings("connection"),
      }),
    );
  }
}
