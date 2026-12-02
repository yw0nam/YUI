/** The Ask window's page: the cards waiting for the user's answer, one at a time, under a head of her face, the card's title, its time left, a pager and 나중에. */

import "../quick-controls/sections/check-line/check-line.css";
import "./ask-window.css";
import { useCallback, useId, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { AskSlotAnswer, AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { AnswerAreaHandle } from "../ask/answer-area";
import { AskCard, AskPrompt } from "../ask/ask-card";
import { Countdown } from "../ask/countdown";
import { mountCloudFrame } from "../cloud/cloud-frame";
import { getLocale, subscribe as subscribeLocale, t } from "../i18n";
import { PluginRequestCard, pluginRequestTitle } from "../plugin-request/plugin-request-card";
import {
  SettingsRequestCard,
  settingsRequestTitle,
} from "../settings-request/settings-request-card";
import { useArrowAlerts } from "./ask-window-alert";
import { useAskHeight } from "./ask-window-height";
import { useAskKeys } from "./ask-window-keys";
import { type AskWindowStore, keyOf, shownIndex, waiting } from "./ask-window-store";

/** The outline: wider puffs than the bubble's, and no tail. */
const ASK_CLOUD = {
  tail: false,
  spacing: 46,
  lift: 1.12,
  corner: 60,
  jitter: 0.3,
  seed: 11,
} as const;

const ARROW = { prev: "m15 6-6 6 6 6", next: "m9 6 6 6-6 6" } as const;

export interface AskWindowProps {
  store: AskWindowStore;
  /** The facade's mount, whose padding the page's height counts. */
  mount: HTMLElement;
  /** Her face, at the head's left. */
  face?: HTMLElement;
  /** Sends an answer; the first handler's result says whether it went out. */
  onAnswer(answer: AskSlotAnswer): boolean;
  /** 나중에, or Escape on a waiting card. */
  onLater(): void;
  /** A failed Plugin request's 닫기, or Escape on it. */
  onDismiss(id: string): void;
  onHeight(px: number): void;
}

/** A page's title in the head: a request's title, or an Ask's prompt. */
function PageTitle({ frame, id, hidden }: { frame: AskSlotFrame; id: string; hidden: boolean }) {
  if (frame.type === "ask") return <AskPrompt frame={frame} id={id} hidden={hidden} />;
  return (
    <div className="yui-ask-window__title yui-settings-card__title" hidden={hidden}>
      {frame.type === "settings_request" ? settingsRequestTitle(frame) : pluginRequestTitle(frame)}
    </div>
  );
}

export function AskWindow({
  store,
  mount,
  face,
  onAnswer,
  onLater,
  onDismiss,
  onHeight,
}: AskWindowProps) {
  const state = useSyncExternalStore(store.subscribe, store.current);
  useSyncExternalStore(subscribeLocale, getLocale);
  const ids = useId();
  const { frames } = state;
  const at = shownIndex(state);
  const shown = frames[at];
  const cards = useRef(new Map<string, AnswerAreaHandle>());
  const prev = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const faceHost = useRef<HTMLSpanElement>(null);
  const el = useRef<HTMLElement>(null);
  const height = useAskHeight({ mount, shown: !state.hidden, report: onHeight });
  const alert = useArrowAlerts(frames, at);
  const sectionRef = useCallback(
    (node: HTMLElement | null) => {
      el.current = node;
      return height.el(node);
    },
    [height],
  );

  useLayoutEffect(() => {
    if (face) faceHost.current?.replaceChildren(face);
  }, [face]);
  useLayoutEffect(() => mountCloudFrame(el.current!, ASK_CLOUD).dispose, []);

  function later(): void {
    // The window hides at once, so the page drops to its entrance's start without a transition.
    store.drop();
    onLater();
  }

  function go(step: number): void {
    const focused = document.activeElement;
    if (!store.go(step)) return;
    // An arrow that turns disabled under focus hands it to the other one.
    if (focused === prev.current && prev.current?.disabled) next.current?.focus();
    if (focused === next.current && next.current?.disabled) prev.current?.focus();
  }

  useAskKeys(mount.ownerDocument, {
    frame: shown,
    card: () => (shown ? cards.current.get(keyOf(shown)) : undefined),
    go,
    later,
    dismiss: onDismiss,
  });

  const className = ["yui-ask-window", state.entered && "is-entered", state.instant && "is-instant"]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      ref={sectionRef}
      className={className}
      role="dialog"
      tabIndex={-1}
      hidden={state.hidden}
      inert={state.leaving}
      aria-label={state.name || undefined}
      data-side={state.side}
    >
      <div className="yui-ask-window__head">
        {face && <span ref={faceHost} className="yui-ask-window__face" />}
        <div className="yui-ask-window__titles">
          <div className="yui-ask-window__title-row">
            {frames.map((frame, i) => (
              <PageTitle
                key={keyOf(frame)}
                frame={frame}
                id={`${ids}-prompt-${i}`}
                hidden={i !== at}
              />
            ))}
            <button
              type="button"
              className="yui-ask-window__later"
              hidden={!shown || !waiting(shown)}
              onClick={later}
            >
              {t("ask_window.later")}
            </button>
          </div>
          <div className="yui-ask-window__time-row">
            {frames.map((frame, i) => (
              <span key={keyOf(frame)} className="yui-ask-window__time-slot" hidden={i !== at}>
                <Countdown
                  expiresAt={
                    frame.type === "plugin_request" && frame.phase ? undefined : frame.expires_at
                  }
                />
              </span>
            ))}
            <div className="yui-ask-window__pager" hidden={frames.length < 2}>
              <span className="yui-ask-window__count" aria-live="polite">
                {`${at + 1}/${frames.length}`}
              </span>
              {(["prev", "next"] as const).map((dir) => {
                const low = dir === "prev" ? alert.before : alert.after;
                return (
                  <button
                    key={dir}
                    ref={dir === "prev" ? prev : next}
                    type="button"
                    className={low ? "yui-ask-window__arrow is-alert" : "yui-ask-window__arrow"}
                    data-go={dir}
                    disabled={dir === "prev" ? at <= 0 : at >= frames.length - 1}
                    aria-label={t(low ? `ask_window.${dir}_low` : `ask_window.${dir}`)}
                    onClick={() => go(dir === "prev" ? -1 : 1)}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d={ARROW[dir]} />
                    </svg>
                  </button>
                );
              })}
            </div>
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
                  ref={(card) => {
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
              ) : (
                <PluginRequestCard frame={frame} onDecision={onAnswer} onDismiss={onDismiss} />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
