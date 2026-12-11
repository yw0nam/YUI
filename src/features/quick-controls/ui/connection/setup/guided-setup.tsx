/**
 * The Connection page's guided part: the lead sentence and the choice of agent with the picked
 * path, or, once a chat server is set, the connected state and the Next group.
 */

import {
  type Ref,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { GuideKey } from "../../../../../contract";
import { releaseGap } from "../../../../../io/chat/push/release-gap";
import { t } from "../../../../../ui/i18n";
import { type SocketWait, useSocketWait } from "../agent/socket/socket-wait";
import { ConnectedState } from "../connected/connected-state";
import { NextGroup } from "../connected/next-group";
import type { PushSocketPanelPort } from "../push-socket-port";
import { type QuickStartDeps, useQuickStart } from "../quick-start/quick-start";
import { isConnected, readChat, shownPick } from "./chat-reading";
import { ChoiceRow, NO_AGENT } from "./choice-row";
import { type GuidedSetupHandle, useGuidedHandle } from "./guided-handle";
import { PickedPath } from "./picked-path";
import "../quick-start/quick-start.css";
import "./setup.css";

export interface GuidedSetupDeps extends QuickStartDeps {
  getDefaultChatApi?: () => string | undefined;
  pushSocket?: PushSocketPanelPort;
  /** Asks her for a guide, as General's Help does. */
  onGuide?: (guide: GuideKey, text: string) => void;
  /** Selects the Voice page. */
  openVoice?: () => void;
}

const NO_SOCKET = () => () => {};

export function GuidedSetup({
  handle,
  openHand,
  ...deps
}: GuidedSetupDeps & { handle: Ref<GuidedSetupHandle>; openHand: () => void }) {
  const [pick, setPick] = useState("");
  const [freeOpen, setFreeOpen] = useState(false);
  // "Connect it" and an agent's Change show row 1 above the connection.
  const [choosing, setChoosing] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [, storesChanged] = useReducer((n: number) => n + 1, 0);
  const pushState = useSyncExternalStore(deps.pushSocket?.onState ?? NO_SOCKET, () =>
    deps.pushSocket?.getState(),
  );
  const onConnected = useRef(deps.onConnected);
  onConnected.current = deps.onConnected;
  const waitRef = useRef<SocketWait | null>(null);

  // Every connect lands here once: the done line, row 1 folds away, and a socket attempt it replaced ends.
  const connectedNow = useCallback((doneKey: string) => {
    waitRef.current?.cancel();
    setDone(doneKey);
    setPick("");
    setFreeOpen(false);
    setChoosing(false);
  }, []);
  const closeChoice = useCallback(() => {
    setChoosing(false);
    setPick("");
  }, []);
  const onAgentConnected = useCallback(() => {
    connectedNow("start.done");
    onConnected.current();
  }, [connectedNow]);
  const quick = useQuickStart({
    ...deps,
    onWritten: (replaced) => connectedNow(replaced ? "start.key_replaced" : "start.done"),
  });
  const wait = useSocketWait(deps.pushSocket, {
    connected: onAgentConnected,
    unchanged: closeChoice,
  });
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

  useGuidedHandle(handle, {
    readChat: () => readChat(deps),
    quick,
    wait,
    revealFree: () => {
      setPick(NO_AGENT);
      setFreeOpen(true);
    },
    endDone: () => setDone(null),
    // Row 1 shown above a connection folds away; a pick with no connection yet stays.
    closeChoice: () => {
      if (choosing) closeChoice();
    },
  });

  const chat = readChat(deps);
  // The last ready seen for an address and whether it named another release; entering the page leaves it be.
  const lastRelease = useRef<{ url: string; gap: boolean } | null>(null);
  useEffect(() => {
    if (chat.api !== "push" || pushState?.kind !== "ready" || pushState.base_url !== chat.url)
      return;
    const named = pushState.backend_version;
    const gap = named !== undefined && releaseGap(__APP_VERSION__, named) !== null;
    if (
      lastRelease.current?.url === chat.url &&
      lastRelease.current.gap &&
      named === __APP_VERSION__
    ) {
      setDone((shown) => shown ?? "release.done");
    }
    lastRelease.current = { url: chat.url, gap };
  }, [pushState, chat.api, chat.url]);
  const connected = isConnected(chat, { pushState, waitPending: wait?.pending() ?? false });
  const picked = shownPick(pick, chat, connected);
  const choice = (
    <div className="yui-sec">
      <p className="yui-sec__note">{t("start.agent_intro")}</p>
      <div className="yui-group">
        <ChoiceRow
          value={picked}
          onPick={(id) => {
            setPick(id);
            setFreeOpen(false);
          }}
        />
        <PickedPath
          pick={picked}
          chat={chat}
          quick={quick}
          freeOpen={freeOpen}
          onFreeOpen={() => setFreeOpen(true)}
          deps={deps}
          wait={wait}
          pushState={pushState}
        />
      </div>
    </div>
  );
  if (!connected) return choice;
  const agent = chat.preset?.agent ? chat.preset : undefined;
  return (
    <>
      {choosing ? choice : null}
      <ConnectedState
        chat={chat}
        done={done}
        quick={quick}
        pushState={pushState}
        reconnectPush={() => deps.pushSocket?.reconnectNow()}
        proactiveSettings={deps.proactiveSettings}
        scheduleSettings={deps.scheduleSettings}
        onChange={
          !agent
            ? openHand
            : choosing
              ? closeChoice
              : () => {
                  setPick(agent.id);
                  setChoosing(true);
                  setDone(null);
                }
        }
      />
      <NextGroup
        openVoice={deps.openVoice}
        onGuide={deps.onGuide}
        connectAgent={agent ? undefined : () => setChoosing(true)}
      />
    </>
  );
}
