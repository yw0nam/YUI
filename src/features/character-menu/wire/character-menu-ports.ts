/** The Character menu's ports over the pet window's stores: what each pill reads and what its pick writes. */

import { isWebSocketApi, type ResistibleAction } from "../../../contract";
import type { MenuHold, MenuState, ThreadsTab } from "../../../io/bridge/settings-bridge";
import { resetConversation } from "../../../io/chat/conversation/reset-conversation";
import type { WebSocketClient } from "../../../io/chat/websocket/websocket-client";
import type { ThreadsClient } from "../../../io/threads/threads-client";
import { isWaiting } from "../../../io/threads/threads-waiting";
import type { SpeakerOption } from "../../../io/voice/voices/speaker-selection";
import type { ThreadsWindowController } from "../../../io/window/openers/threads-window";
import { createLogger } from "../../../logger";
import { effectiveChatApi } from "../../../settings/backend/endpoints-settings";
import type { SettingsTab } from "../../../settings/panels/settings-tabs";
import type { FlagSettingsStore } from "../../../settings/persisted-store";
import type { PetWindows } from "../../../settings/preset/pet-windows";
import type { RestState } from "../../../settings/rest/rest-choices";
import type { SettingsStores } from "../../../settings/settings-stores";
import type { TurnNoticeStore } from "../../../ui/chips/turn-notice";
import type { VoiceInputStatus } from "../../../ui/chips/voice-input-status";
import { t } from "../../../ui/i18n";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import type { MenuActions } from "../ui/character-menu";

const log = createLogger("character-menu-ports");

/** What Reset chat hands `resetConversation`. */
type ResetInput = Parameters<typeof resetConversation>[0];

/** What the menu reaches outside the pet window's stores, handed over by the window's entry. */
export interface CharacterMenuHost {
  boundId: string | null;
  /** Her name, shown above her head while the menu is open. */
  name: () => string;
  petWindows: Pick<PetWindows, "close">;
  /** Main's Threads window; null in a bound pet window, which asks main for it. */
  threadsWindow: Pick<ThreadsWindowController, "open"> | null;
  emitThreadsOpenRequest: (tab: ThreadsTab) => void;
  announceSessionReset: () => void;
}

interface Selection<T> {
  list(): T[];
  getActiveId(): string;
}

const options = <T extends { id: string; label?: string }>(selection: Selection<T>) =>
  selection.list().map((o) => ({ id: o.id, label: o.label ?? o.id }));

function select<T extends { id: string }>(
  selection: Selection<T>,
  swap: (option: T) => Promise<void>,
  id: string,
): Promise<void> {
  const option = selection.list().find((o) => o.id === id);
  if (!option) return Promise.resolve();
  return swap(option).catch((err) => log.warn("select_failed", { error: String(err) }));
}

function flip(store: { setEnabled(on: boolean): void }, logKey: string, on: boolean): void {
  store.setEnabled(on);
  log.info(logKey, { enabled: on });
}

export function createCharacterMenuPorts(deps: {
  host: CharacterMenuHost;
  stores: Pick<
    SettingsStores,
    "restSettings" | "basePaceSettings" | "unifiedChatSwitch" | "endpointsSettings"
  >;
  /** What holds her own turns now, read fresh. */
  rest: () => RestState | null;
  /** Steps every character window aside until Resume. */
  stepAside: () => Promise<void> | void;
  /** This window's Click-through flag. */
  clickThrough: Pick<FlagSettingsStore, "get" | "setEnabled">;
  /** Her attitude toward the user; null while Relations are off. */
  attitude: () => MenuState["attitude"];
  surfaces: Pick<Surfaces, "isInputOpen" | "summonInput" | "dismissInput">;
  /** Whether the Things to do list can open beside her input now. */
  things: () => MenuState["things"];
  /** Opens her input with the Things to do list beside it. */
  openThings: () => void;
  voiceInputStatus: Pick<VoiceInputStatus, "get" | "set">;
  openSettings: (page?: SettingsTab) => void;
  vrm: {
    vrmSelection: Selection<{ id: string; label?: string; url: string }>;
    swapVrm(option: { id: string; url: string }): Promise<void>;
  };
  speaker: {
    speakerSelection: Selection<SpeakerOption>;
    swapSpeaker(option: SpeakerOption): Promise<void>;
  };
  conversation: {
    sessionDiagnostics: ResetInput["sessionDiagnostics"];
    chatHistoryStore: ResetInput["transcript"];
  };
  /** The bundled chat transport, while the config has loaded. */
  getDefaultChatApi: () => string | undefined;
  webSocketClient?: Pick<WebSocketClient, "sendReset">;
  threads: Pick<ThreadsClient, "threads"> | null;
  /** This preset's letters: open() lists its open letters, which mark the unread entry. */
  letters: { open(): readonly { read_at: number | null }[]; subscribe(cb: () => void): () => void };
  /** Opens the Letters window. */
  openLetters: () => void;
  stopTurn: () => void;
  clearLocalAccess?: () => Promise<void> | void;
  /** The picks the open session may resist, read from the playful gate. */
  getResistibleActions?: (sessionId: string) => readonly ResistibleAction[];
  /** Exits the app through the Tauri command. */
  quitApp?: () => Promise<void> | void;
  /** The Quit take owned by the pet window; absent when no take is wired. */
  quitTake?: {
    request(side: "left" | "right"): Promise<void>;
    putBack(): void;
    hover(over: "slot" | "held" | null): void;
    hold(): MenuHold | undefined;
  };
  /** The pet window's failure notice store. */
  notice?: Pick<TurnNoticeStore, "show" | "clear">;
}): { read(sessionId?: string): MenuState; actions: MenuActions } {
  const { host, stores, surfaces, vrm, speaker } = deps;
  const isWebSocket = () =>
    isWebSocketApi(
      effectiveChatApi(stores.endpointsSettings.get().chat_api, deps.getDefaultChatApi()),
    );
  return {
    read: (sessionId) => {
      const hold = deps.quitTake?.hold();
      const focusBreak = stores.restSettings.focusBreak();
      return {
        talk: surfaces.isInputOpen(),
        things: deps.things(),
        rest: deps.rest(),
        clickThrough: deps.clickThrough.get().enabled,
        listen: deps.voiceInputStatus.get().state !== "idle",
        unified: stores.unifiedChatSwitch.get().enabled,
        bodies: options(vrm.vrmSelection),
        body: vrm.vrmSelection.getActiveId(),
        voices: options(speaker.speakerSelection),
        voice: speaker.speakerSelection.getActiveId(),
        pace: stores.basePaceSettings.get().pace,
        waiting: deps.threads?.threads().filter(isWaiting).length ?? 0,
        lettersUnread: deps.letters.open().filter((l) => l.read_at === null).length,
        attitude: deps.attitude(),
        ...(deps.getResistibleActions && sessionId !== undefined
          ? { resistibleActions: deps.getResistibleActions(sessionId) }
          : {}),
        ...(hold === undefined ? {} : { hold }),
        ...(focusBreak && { focusBreak: { endsAt: focusBreak.endsAt } }),
      };
    },
    actions: {
      talk: (open) => (open ? surfaces.summonInput() : surfaces.dismissInput()),
      things: deps.openThings,
      rest: (choice) => {
        if (choice === "end") stores.restSettings.end();
        else stores.restSettings.start(choice);
        log.info("rest_set", { choice, via: "character_menu" });
      },
      stepAside: () => deps.stepAside(),
      clickThrough: (on) => flip(deps.clickThrough, "click_through_toggle", on),
      listen: (on) => deps.voiceInputStatus.set(on ? "listening" : "idle"),
      settings: (page) => deps.openSettings(page),
      body: (id) => select(vrm.vrmSelection, vrm.swapVrm, id),
      voice: (id) => select(speaker.speakerSelection, speaker.swapSpeaker, id),
      pace: (pace) => stores.basePaceSettings.setPace(pace),
      // A bridge drops its own emits, so main opens its Threads window itself.
      threads: (tab) => {
        if (host.threadsWindow) host.threadsWindow.open(undefined, tab);
        else host.emitThreadsOpenRequest(tab);
      },
      letters: () => deps.openLetters(),
      unified: (on) => flip(stores.unifiedChatSwitch, "unified_chat_toggle", on),
      reset: () =>
        resetConversation({
          transcript: deps.conversation.chatHistoryStore,
          sessionDiagnostics: deps.conversation.sessionDiagnostics,
          stopTurn: deps.stopTurn,
          clearLocalAccess: deps.clearLocalAccess,
          announceSessionReset: host.announceSessionReset,
          webSocket: isWebSocket() ? deps.webSocketClient : undefined,
          log,
        }),
      turnOff: () => {
        if (host.boundId !== null) host.petWindows.close(host.boundId);
      },
      quit: () => {
        Promise.resolve()
          .then(() => deps.quitApp?.())
          .catch((err) => {
            log.warn("quit_failed", { error: String(err) });
            const notice = deps.notice;
            notice?.show({
              message: t("character_menu.quit_failed"),
              action: { label: t("boot.error_dismiss"), onClick: () => notice.clear() },
            });
          });
      },
      take: (side) => deps.quitTake?.request(side),
      putBack: () => deps.quitTake?.putBack(),
      hover: (over) => deps.quitTake?.hover(over),
    },
  };
}
