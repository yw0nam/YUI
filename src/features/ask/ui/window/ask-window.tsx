/** The Ask window's page: the cards waiting for the user's answer, one at a time, in a letter card whose head shows the kind, the title, her name, the time left and the pager. */

import "../../../../ui/controls/card-window/card-window.css";
import "../../../../ui/controls/check-line/check-line.css";
import "./ask-window.css";
import clsx from "clsx";
import {
  type MouseEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import type { LocalAccessRequestFrame } from "../../../../contract";
import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import { getLocale, subscribe as subscribeLocale } from "../../../../ui/i18n";
import { clippedEdges } from "../../../../ui/scroll-fade/scroll-fade";
import type { AskCardHandle } from "../card/ask-card";
import { AskCard } from "../card/ask-card";
import {
  type AlsoRunCommand,
  type LocalAccessAnswerPort,
  LocalAccessRequestCard,
  type LocalAccessRequestCardHandle,
} from "../local-access-request/local-access-request-card";
import { PluginRequestCard } from "../plugin-request/plugin-request-card";
import { SettingsRequestCard } from "../settings-request/settings-request-card";
import { AskHead } from "./ask-head";
import { useAskHeight } from "./ask-window-height";
import { useAskKeys } from "./ask-window-keys";
import { revealAboveActions } from "./ask-window-reveal";
import { type AskWindowStore, keyOf, shownIndex } from "./ask-window-store";

/** How far an arrow key scrolls a card taller than the window. */
const SCROLL_STEP_PX = 56;

/** Drops a double-click's second click on an answer: the next step or card draws its answers in the same place. */
function ignoreRepeatedAnswer(e: MouseEvent<HTMLElement>): void {
  if (e.detail <= 1 || !(e.target as Element).closest(".yui-ask-card__actions")) return;
  e.preventDefault();
  e.stopPropagation();
}

export interface AskWindowProps {
  store: AskWindowStore;
  /** The facade's mount, whose padding the page's height counts. */
  mount: HTMLElement;
  /** Her face, before her name in the head. */
  face?: HTMLElement;
  /** Sends an answer; the first handler's result says whether it went out. */
  onAnswer(answer: AskWindowAnswer): boolean;
  /** Sends a folder access answer directly to Rust. */
  onLocalAccessAnswer: LocalAccessAnswerPort;
  /** 나중에, or Escape on a waiting card. */
  onLater(): void;
  /** A failed Plugin request's 닫기, or Escape on it. */
  onDismiss(id: string): void;
  onHeight(px: number): void;
  /** Starts the OS window drag from a press on the head, outside its buttons. */
  startDragging(): void;
}

/** Other waiting exec frames in this Ask window, released together if allow_all is confirmed. */
function otherWaitingExecs(
  frames: readonly AskWindowFrame[],
  current: LocalAccessRequestFrame,
): AlsoRunCommand[] | undefined {
  if (current.kind !== "exec") return undefined;
  const list: AlsoRunCommand[] = [];
  for (const other of frames) {
    if (
      other.type === "local_access_request" &&
      other.kind === "exec" &&
      other.phase === undefined &&
      other.request_id !== current.request_id &&
      other.command !== undefined
    ) {
      list.push({
        request_id: other.request_id,
        command: other.command,
        folder_path: other.folder_path,
      });
    }
  }
  return list;
}

export function AskWindow({
  store,
  mount,
  face,
  onAnswer,
  onLocalAccessAnswer,
  onLater,
  onDismiss,
  onHeight,
  startDragging,
}: AskWindowProps) {
  const state = useSyncExternalStore(store.subscribe, store.current);
  useSyncExternalStore(subscribeLocale, getLocale);
  const ids = useId();
  const titleId = (index: number) => `${ids}-prompt-${index}`;
  const { frames } = state;
  const at = shownIndex(state);
  const shown = frames[at];
  const shownKey = shown ? keyOf(shown) : undefined;
  const isExecShown =
    !state.hidden &&
    !state.leaving &&
    shown?.type === "local_access_request" &&
    shown.kind === "exec" &&
    shown.phase === undefined;
  const cards = useRef(new Map<string, AskCardHandle>());
  const localCards = useRef(new Map<string, LocalAccessRequestCardHandle>());
  // The command cards showing their allow-all warning, which the head shows too.
  const [warned, setWarned] = useState<ReadonlySet<string>>(new Set());
  const shownWarned = shownKey !== undefined && warned.has(shownKey);
  const [clipped, setClipped] = useState(false);
  const measureClip = (box: HTMLElement) => setClipped(clippedEdges(box).below);
  const height = useAskHeight({
    mount,
    shown: !state.hidden,
    report: onHeight,
    onLayout: measureClip,
  });
  // Another card, or the warning, is read from its top.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a page change is what starts it at the top.
  useLayoutEffect(() => {
    if (height.scrollBox) height.scrollBox.scrollTop = 0;
  }, [height, shownKey, shownWarned]);
  function later(): void {
    // The window hides at once, so the page drops to its entrance's start without a transition.
    store.drop();
    onLater();
  }

  function setWarning(key: string, open: boolean): void {
    setWarned((now) => {
      const next = new Set(now);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  useAskKeys(mount.ownerDocument, {
    frame: shown,
    card: () => (shown ? cards.current.get(keyOf(shown)) : undefined),
    onEscape: () => (shown ? (localCards.current.get(keyOf(shown))?.onEscape() ?? false) : false),
    go: store.go,
    scroll: (step) => {
      if (height.scrollBox) height.scrollBox.scrollTop += step * SCROLL_STEP_PX;
    },
    later,
    dismiss: onDismiss,
  });

  return (
    <section
      ref={height.el}
      className={clsx(
        "yui-card-window",
        "yui-ask-window",
        state.entered && "is-entered",
        state.instant && "is-instant",
      )}
      role="dialog"
      tabIndex={-1}
      hidden={state.hidden}
      inert={state.leaving}
      aria-label={state.name || undefined}
      data-side={state.side}
      onClickCapture={ignoreRepeatedAnswer}
    >
      <AskHead
        frames={frames}
        at={at}
        name={state.name}
        face={face}
        titleId={titleId}
        focusKey={isExecShown ? shownKey : undefined}
        warned={warned}
        onLater={later}
        onGo={store.go}
        startDragging={startDragging}
      />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only hears its cards' fields, which bubble */}
      <div
        ref={height.scroller}
        className={clsx("yui-ask-window__pages", clipped && "is-clipped")}
        onScroll={(e) => flushSync(() => measureClip(e.currentTarget))}
        onFocus={revealAboveActions}
        onInput={revealAboveActions}
      >
        {frames.map((frame, i) => {
          const key = keyOf(frame);
          return (
            <div key={key} ref={height.page} className="yui-ask-window__page" hidden={i !== at}>
              {frame.type === "ask" ? (
                <AskCard
                  handle={(card) => {
                    if (!card) return;
                    cards.current.set(key, card);
                    return () => void cards.current.delete(key);
                  }}
                  frame={frame}
                  promptId={titleId(i)}
                  onAnswer={onAnswer}
                />
              ) : frame.type === "settings_request" ? (
                <SettingsRequestCard frame={frame} onDecision={onAnswer} />
              ) : frame.type === "plugin_request" ? (
                <PluginRequestCard frame={frame} onDecision={onAnswer} onDismiss={onDismiss} />
              ) : (
                <LocalAccessRequestCard
                  handle={(card) => {
                    if (!card) return;
                    localCards.current.set(key, card);
                    return () => void localCards.current.delete(key);
                  }}
                  frame={frame}
                  answer={onLocalAccessAnswer}
                  alsoRuns={otherWaitingExecs(frames, frame)}
                  warning={warned.has(key)}
                  onWarning={(open) => setWarning(key, open)}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
