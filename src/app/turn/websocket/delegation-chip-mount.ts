/** The delegation chip's lazy mount and its suppression port. */
import type { DelegationsStore } from "../../../io/bridge/delegations/delegations-store";
import type { WebSocketClient } from "../../../io/chat/websocket/websocket-client";
import {
  createDelegationChipSettings,
  type DelegationChipSettingsStore,
  localStorageDelegationChipStorage,
} from "../../../settings/panels/delegation-chip-settings";
import type { MessageWindowMode } from "../../../settings/panels/message-window-settings";
import { createDelegationChip } from "../../../ui/chips/delegation-chip";

/**
 * The delegation chip's lazy mount — wireWebSocketMode's chip seam. Created only for WebSocket mode and
 * disposed when the mode leaves; suppressed while a host port says so (the pet: the popped
 * message window carries the surfaces). A fold store the host passes in is
 * the host's to dispose; without one the mount creates and disposes its own.
 */
export function createDelegationChipMount(deps: {
  mount: HTMLElement;
  store: Pick<DelegationsStore, "get" | "runningCount" | "subscribe">;
  webSocketState: Pick<WebSocketClient, "getState" | "onState">;
  onOpenSettings: () => void;
  collapsed?: DelegationChipSettingsStore;
  suppression?: { get(): boolean; subscribe(cb: () => void): () => void };
}): { create(): void; dispose(): void } {
  let chip: ReturnType<typeof createDelegationChip> | null = null;
  let ownCollapsed: DelegationChipSettingsStore | null = null;
  let offSuppression: (() => void) | null = null;
  return {
    // Only WebSocket mode carries a delegations list; the chip draws whatever the socket feeds the store.
    create: () => {
      ownCollapsed = deps.collapsed
        ? null
        : createDelegationChipSettings({ storage: localStorageDelegationChipStorage() });
      chip = createDelegationChip({
        mount: deps.mount,
        store: deps.store,
        collapsed: (deps.collapsed ?? ownCollapsed)!,
        webSocketState: deps.webSocketState,
        onOpenSettings: deps.onOpenSettings,
        suppressed: deps.suppression?.get(),
      });
      offSuppression =
        deps.suppression?.subscribe(() => chip?.setSuppressed(deps.suppression!.get())) ?? null;
    },
    dispose: () => {
      offSuppression?.();
      offSuppression = null;
      chip?.dispose();
      ownCollapsed?.dispose();
      chip = null;
      ownCollapsed = null;
    },
  };
}

/**
 * The pet's suppression port — the chip is hidden while the popped message window carries the
 * surfaces, shown again while docked. Takes the pet's own reader (wireMessageSurfaces' `getMode`,
 * with its isTauri guard), never the settings store directly.
 */
export function messageWindowSuppression(deps: {
  getMode: () => MessageWindowMode;
  subscribe: (cb: () => void) => () => void;
}): { get(): boolean; subscribe(cb: () => void): () => void } {
  return {
    get: () => deps.getMode() === "popped",
    subscribe: (cb) => deps.subscribe(() => cb()),
  };
}
