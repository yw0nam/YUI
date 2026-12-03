/** The speech bubble's shell as drawn: the Ask-chip clearance, the tools, the box around the text island, the speech actions and the ▼ marker. */

import { type MouseEvent as ReactMouseEvent, useSyncExternalStore } from "react";
import type { SpeechAction } from "../../io/bridge/message/message-remote";
import { Glyph } from "../glyph/glyph";
import { type Locale, t } from "../i18n";
import { POP_ICON_ATTRS, POP_ICON_PATHS } from "../input/pop-icon";
import type { DrawStore } from "../react-root/draw-store";

export interface SpeechBubbleDraw {
  /** Changes on a locale switch, so the labels render again. */
  locale: Locale;
  /** The buttons under the text; an empty list hides the slot. */
  actions: readonly SpeechAction[];
  /** Changes with each list shown, so a replacement remounts its buttons. */
  actionsKey: number;
  /** The ▼ marker shows. */
  next: boolean;
}

const CLOSE_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  "aria-hidden": "true",
} as const;
const CLOSE_PATHS = '<path d="M6 6l12 12M18 6L6 18"/>';

interface SpeechBubbleViewProps {
  store: DrawStore<SpeechBubbleDraw>;
  onClose(): void;
  onBoxClick(event: MouseEvent): void;
}

export function SpeechBubbleView({ store, onClose, onBoxClick }: SpeechBubbleViewProps) {
  const { actions, actionsKey, next } = useSyncExternalStore(store.subscribe, store.get);

  function handleBoxClick(e: ReactMouseEvent): void {
    onBoxClick(e.nativeEvent);
  }

  return (
    <div className="yui-bubble__clearance">
      <div className="yui-bubble__float">
        <div className="yui-bubble__tools">
          <button
            className="yui-bubble__pop"
            type="button"
            aria-label={t("aria.pop_message")}
            title={t("aria.pop_message")}
          >
            <Glyph attrs={POP_ICON_ATTRS} paths={POP_ICON_PATHS} />
          </button>
          <button
            className="yui-bubble__close"
            type="button"
            aria-label={t("aria.dismiss_bubble")}
            title={t("aria.dismiss_bubble")}
            onClick={onClose}
          >
            <Glyph attrs={CLOSE_ATTRS} paths={CLOSE_PATHS} />
          </button>
        </div>
        <div className="yui-bubble__frame">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer shortcut to the rest of the line; the line is also announced in full */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: a pointer shortcut to the rest of the line; the line is also announced in full */}
          <div className="yui-bubble__box" onClick={handleBoxClick}>
            {/* The island: the facade fills the scroller with the quote, the streamed text and the caret. */}
            <div className="yui-bubble__scroll" />
            <span className="yui-bubble__speech-action" hidden={actions.length === 0}>
              {actions.map((action, i) => (
                <button
                  // biome-ignore lint/suspicious/noArrayIndexKey: a button is its position in the list shown
                  key={`${actionsKey}:${i}`}
                  type="button"
                  disabled={action.busy === true}
                  onClick={() => action.onClick()}
                >
                  {action.label}
                </button>
              ))}
            </span>
          </div>
          <span className="yui-bubble__next" aria-hidden="true" hidden={!next}>
            ▼
          </span>
        </div>
      </div>
    </div>
  );
}
