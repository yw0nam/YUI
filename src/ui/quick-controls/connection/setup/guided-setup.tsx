/**
 * The Connection page's guided part: the lead sentence and the choice of agent with the picked
 * path, or, once a chat server is set, the connected state and the Next group.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { GuideKey } from "../../../../contract";
import { t } from "../../../i18n";
import { type SocketWait, useSocketWait } from "../agent/socket/socket-wait";
import { ConnectedState } from "../connected/connected-state";
import { NextGroup } from "../connected/next-group";
import { useTokenStatus } from "../connected/token-status";
import type { PushSocketPanelPort } from "../push-socket-port";
import { type QuickStartDeps, useQuickStart } from "../quick-start/quick-start";
import { entryCheck, holdsKey, isConnected, readChat } from "./chat-reading";
import { ChoiceRow, NO_AGENT } from "./choice-row";
import { PickedPath } from "./picked-path";
import "./setup.css";

export interface GuidedSetupDeps extends QuickStartDeps {
  getDefaultChatApi?: () => string | undefined;
  pushSocket?: PushSocketPanelPort;
  /** Asks her for a guide, as General's Help does. */
  onGuide?: (guide: GuideKey, text: string) => void;
  /** Selects the Voice page. */
  openVoice?: () => void;
}

/** What the page calls on the guided part; set while it is mounted. */
export interface GuidedSetupHandle {
  current: {
    /** The key field here is the server's in use: no server yet, or the free key's. */
    holdsKey(): boolean;
    /** A server is set that the guided part does not name, so "Set it by hand" opens on mount. */
    opensHand(): boolean;
    /** Reveals the free key's field and focuses it. */
    focusKey(): void;
    /** The page was entered: the done line ends and, unless "Set it by hand" checks, the connection is checked. */
    entered(handOpen: boolean): void;
    /** The window came back to the front: the free key's stored key is checked. */
    windowFocused(): void;
    /** The panel closed: the done line ends and a check in flight is dropped. */
    closed(): void;
  } | null;
}

const NO_SOCKET = () => () => {};

export function GuidedSetup({
  handle,
  openHand,
  ...deps
}: GuidedSetupDeps & { handle: GuidedSetupHandle; openHand: () => void }) {
  const [pick, setPick] = useState("");
  const [freeOpen, setFreeOpen] = useState(false);
  // "Connect it" shows row 1 above a connection that is no agent.
  const [choosing, setChoosing] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [, storesChanged] = useReducer((n: number) => n + 1, 0);
  const pushState = useSyncExternalStore(deps.pushSocket?.onState ?? NO_SOCKET, () =>
    deps.pushSocket?.getState(),
  );

  const waitRef = useRef<SocketWait | null>(null);
  // Every connect lands here once: the done line, and row 1 folds away; a socket attempt it replaced ends.
  const connectedNow = useCallback((doneKey: string) => {
    waitRef.current?.cancel();
    setDone(doneKey);
    setPick("");
    setFreeOpen(false);
    setChoosing(false);
  }, []);
  const quick = useQuickStart({
    ...deps,
    onWritten: (replaced) => connectedNow(replaced ? "start.key_replaced" : "start.done"),
  });
  const tokenStatus = useTokenStatus(deps.getFetch);
  const [onAgentConnected] = useState(() => () => {
    connectedNow("start.done");
    deps.onConnected();
  });
  const wait = useSocketWait(deps.pushSocket, onAgentConnected);
  waitRef.current = wait;

  const { endpointsSettings, chatKeySettings } = deps;
  useEffect(() => {
    const offEndpoints = endpointsSettings.subscribe(storesChanged);
    const offKey = chatKeySettings.subscribe(storesChanged);
    return () => {
      offEndpoints();
      offKey();
    };
  }, [endpointsSettings, chatKeySettings]);

  useLayoutEffect(() => {
    handle.current = {
      holdsKey: () => holdsKey(readChat(deps)),
      opensHand: () => readChat(deps).server === "other",
      focusKey(): void {
        if (quick.isConnected()) {
          quick.focusKey();
          return;
        }
        setPick(NO_AGENT);
        setFreeOpen(true);
        quick.paste.requestFocus();
      },
      entered(handOpen): void {
        setDone(null);
        if (handOpen) return;
        const chat = readChat(deps);
        const check = entryCheck(chat);
        if (check === "free") quick.entered();
        else if (check === "token") tokenStatus.run(chat.url, chat.key);
        else if (check === "socket") wait?.watch();
      },
      windowFocused: () => quick.entered(),
      closed(): void {
        setDone(null);
        tokenStatus.abort();
      },
    };
    return () => {
      handle.current = null;
    };
  });

  const chat = readChat(deps);
  const connected = isConnected(chat, {
    freeKeyStored: quick.on,
    pushState,
    waitPending: wait?.pending() ?? false,
  });
  // A socket agent's connection that is not open yet shows its path, waiting.
  const shownPick = pick || (!connected && chat.server === "agent" ? (chat.preset?.id ?? "") : "");
  const choice = (
    <div className="yui-sec">
      <p className="yui-sec__note">{t("start.agent_intro")}</p>
      <div className="yui-group">
        <ChoiceRow
          value={shownPick}
          onPick={(id) => {
            setPick(id);
            setFreeOpen(false);
          }}
        />
        <PickedPath
          pick={shownPick}
          chat={chat}
          quick={quick}
          freeOpen={freeOpen}
          onFreeOpen={() => setFreeOpen(true)}
          deps={deps}
          onAgentConnected={onAgentConnected}
          wait={wait}
          pushState={pushState}
        />
      </div>
    </div>
  );
  if (!connected) return choice;
  return (
    <>
      {choosing ? choice : null}
      <ConnectedState
        chat={chat}
        done={done}
        quick={quick}
        pushState={pushState}
        reconnectPush={() => deps.pushSocket?.reconnectNow()}
        tokenStatus={tokenStatus}
        onChange={() => {
          if (!chat.preset?.agent) {
            openHand();
            return;
          }
          setPick(chat.preset.id);
          setChoosing(true);
        }}
      />
      <NextGroup
        openVoice={deps.openVoice}
        onGuide={deps.onGuide}
        connectAgent={chat.preset?.agent ? undefined : () => setChoosing(true)}
      />
    </>
  );
}
