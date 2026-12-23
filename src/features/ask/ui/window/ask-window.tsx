/** The Ask window's page: the cards waiting for the user's answer, one at a time, under a head of her face, the card's title, its time left, a pager and 나중에. */

import "../../../../ui/controls/check-line/check-line.css";
import "./ask-window.css";
import clsx from "clsx";
import {
  type MouseEvent,
  type Ref,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { LocalAccessRequestFrame } from "../../../../contract";
import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import { mountCloudFrame } from "../../../../ui/cloud/cloud-frame";
import { Button } from "../../../../ui/controls/button/button";
import { getLocale, subscribe as subscribeLocale, t } from "../../../../ui/i18n";
import { RefMount } from "../../../../ui/ref-mount/ref-mount";
import type { AskCardHandle } from "../card/ask-card";
import { AskCard } from "../card/ask-card";
import { AskPrompt } from "../card/ask-prompt";
import {
  type AlsoRunCommand,
  type LocalAccessAnswerPort,
  LocalAccessRequestCard,
  type LocalAccessRequestCardHandle,
  localAccessRequestTitle,
} from "../local-access-request/local-access-request-card";
import { PluginRequestCard, pluginRequestTitle } from "../plugin-request/plugin-request-card";
import {
  SettingsRequestCard,
  settingsRequestTitle,
} from "../settings-request/settings-request-card";
import { AskPager } from "./ask-pager";
import { useAskHeight } from "./ask-window-height";
import { useAskKeys } from "./ask-window-keys";
import { type AskWindowStore, keyOf, shownIndex, waiting } from "./ask-window-store";
import { Countdown } from "./countdown";

/** The outline: wider puffs than the bubble's, and no tail. */
const ASK_CLOUD = {
  tail: false,
  spacing: 46,
  lift: 1.12,
  corner: 60,
  jitter: 0.3,
  seed: 11,
} as const;

export interface AskWindowProps {
  store: AskWindowStore;
  /** The facade's mount, whose padding the page's height counts. */
  mount: HTMLElement;
  /** Her face, at the head's left. */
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

/** A page's title in the head: a request's title, a 1-question Ask's prompt, or a multi-question Ask's heading. */
function PageTitle({
  frame,
  id,
  hidden,
  titleRef,
}: {
  frame: AskWindowFrame;
  id: string;
  hidden: boolean;
  titleRef?: Ref<HTMLDivElement>;
}) {
  if (frame.type === "ask") {
    if (frame.ask.questions.length === 1) {
      return (
        <AskPrompt
          prompt={frame.ask.questions[0]!.prompt}
          expiresAt={frame.expires_at}
          id={id}
          hidden={hidden}
        />
      );
    }
    return (
      <div id={id} className="yui-ask-window__title yui-settings-card__title" hidden={hidden}>
        {frame.ask.title ?? t("ask.multi_title")}
      </div>
    );
  }
  return (
    <div
      ref={titleRef}
      className="yui-ask-window__title yui-settings-card__title"
      tabIndex={-1}
      hidden={hidden}
    >
      {frame.type === "settings_request"
        ? settingsRequestTitle(frame)
        : frame.type === "plugin_request"
          ? pluginRequestTitle(frame)
          : localAccessRequestTitle(frame)}
    </div>
  );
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
  const titles = useRef(new Map<string, HTMLDivElement>());
  const height = useAskHeight({ mount, shown: !state.hidden, report: onHeight });
  useLayoutEffect(() => {
    const section = height.element;
    if (section) return mountCloudFrame(section, ASK_CLOUD).dispose;
  }, [height]);
  useLayoutEffect(() => {
    if (isExecShown && shownKey) {
      titles.current.get(shownKey)?.focus({ preventScroll: true });
    }
  }, [isExecShown, shownKey]);

  function later(): void {
    // The window hides at once, so the page drops to its entrance's start without a transition.
    store.drop();
    onLater();
  }

  function onHeadMouseDown(event: MouseEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    if ((event.target as Element).closest("button")) return;
    startDragging();
  }

  useAskKeys(mount.ownerDocument, {
    frame: shown,
    card: () => (shown ? cards.current.get(keyOf(shown)) : undefined),
    onEscape: () => (shown ? (localCards.current.get(keyOf(shown))?.onEscape() ?? false) : false),
    go: store.go,
    later,
    dismiss: onDismiss,
  });

  return (
    <section
      ref={height.el}
      className={clsx(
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
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a press drags the OS window, as her plate does */}
      <div className="yui-ask-window__head" onMouseDown={onHeadMouseDown}>
        {face && (
          <RefMount
            className="yui-ask-window__face"
            mount={(host) => {
              host.append(face);
              return () => face.remove();
            }}
            deps={[face]}
          />
        )}
        <div className="yui-ask-window__titles">
          <div className="yui-ask-window__title-row">
            {frames.map((frame, i) => {
              const key = keyOf(frame);
              return (
                <PageTitle
                  key={key}
                  frame={frame}
                  id={`${ids}-prompt-${i}`}
                  hidden={i !== at}
                  titleRef={(node) => {
                    if (node) titles.current.set(key, node);
                    else titles.current.delete(key);
                  }}
                />
              );
            })}
            <Button
              variant="quiet"
              size="sm"
              className="yui-ask-window__later"
              hidden={!shown || !waiting(shown)}
              onClick={later}
            >
              {t("ask_window.later")}
            </Button>
          </div>
          <div className="yui-ask-window__time-row">
            {frames.map((frame, i) => (
              <span key={keyOf(frame)} className="yui-ask-window__time-slot" hidden={i !== at}>
                <Countdown
                  expiresAt={
                    (frame.type === "plugin_request" || frame.type === "local_access_request") &&
                    frame.phase
                      ? undefined
                      : frame.expires_at
                  }
                />
              </span>
            ))}
            <AskPager frames={frames} at={at} onGo={store.go} />
          </div>
        </div>
      </div>
      <div ref={height.scroller} className="yui-ask-window__pages">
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
                  promptId={`${ids}-prompt-${i}`}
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
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
