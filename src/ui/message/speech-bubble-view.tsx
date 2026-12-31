/** The speech bubble's shell as drawn: the Ask-chip clearance, the tools, the box around the text island, and the speech actions. */

import "../chips/floating-chip/floating-round.css";
import clsx from "clsx";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  useSyncExternalStore,
} from "react";
import type { SpeechAction } from "../../io/bridge/message/message-remote";
import { Button } from "../controls/button/button";
import { Glyph } from "../glyph/glyph";
import { BOLD_ICON_ATTRS, CHEVRON_DOWN_PATHS, CROSS_PATHS } from "../glyph/glyph-markup";
import { type Locale, t } from "../i18n";
import { POP_ICON_PATHS } from "../input/pop-icon";
import type { DrawStore } from "../react-root/draw-store";

export interface SpeechBubbleDraw {
  /** Changes on a locale switch, so the labels render again. */
  locale: Locale;
  /** The buttons under the text; an empty list hides the slot. */
  actions: readonly SpeechAction[];
  /** Changes with each list shown, so a replacement remounts its buttons. */
  actionsKey: number;
  /** True while the line pages, making the box keyboard-focusable for Enter/Space. */
  paged: boolean;
  /** True while more pages follow and the shown page finished typing. */
  moreShown: boolean;
}

interface SpeechBubbleViewProps {
  store: DrawStore<SpeechBubbleDraw>;
  onClose(): void;
  onBoxClick(event: MouseEvent): void;
  onBoxKeyDown(event: KeyboardEvent): void;
}

export function SpeechBubbleView({
  store,
  onClose,
  onBoxClick,
  onBoxKeyDown,
}: SpeechBubbleViewProps) {
  const { actions, actionsKey, paged, moreShown } = useSyncExternalStore(
    store.subscribe,
    store.get,
  );

  function handleBoxClick(e: ReactMouseEvent): void {
    onBoxClick(e.nativeEvent);
  }

  function handleBoxKeyDown(e: ReactKeyboardEvent): void {
    onBoxKeyDown(e.nativeEvent);
  }

  return (
    <div className="yui-bubble__clearance">
      <div className="yui-bubble__float">
        <div className="yui-bubble__tools">
          <Button
            className="yui-floating-round yui-bubble__pop"
            variant="quiet"
            size="sm"
            iconOnly
            aria-label={t("aria.pop_message")}
            title={t("aria.pop_message")}
          >
            <Glyph attrs={BOLD_ICON_ATTRS} paths={POP_ICON_PATHS} />
          </Button>
          <Button
            className="yui-floating-round yui-bubble__close"
            variant="quiet"
            size="sm"
            iconOnly
            aria-label={t("aria.dismiss_bubble")}
            title={t("aria.dismiss_bubble")}
            onClick={onClose}
          >
            <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
          </Button>
        </div>
        <div className="yui-bubble__frame">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer and keyboard shortcut to complete or turn pages; the line is announced in full */}
          <div
            className="yui-bubble__box"
            tabIndex={paged ? 0 : undefined}
            onClick={handleBoxClick}
            onKeyDown={handleBoxKeyDown}
          >
            {/* The island: the facade fills the scroller with the quote, the streamed text and the caret. */}
            <div className="yui-bubble__scroll" />
            <div className="yui-bubble__scroll yui-bubble__measure" aria-hidden="true" />
            <span className={clsx("yui-bubble__more", moreShown && "is-on")} aria-hidden="true">
              <Glyph attrs={BOLD_ICON_ATTRS} paths={CHEVRON_DOWN_PATHS} />
            </span>
            <span className="yui-bubble__speech-action" hidden={actions.length === 0}>
              {actions.map((action, i) => (
                <Button
                  // biome-ignore lint/suspicious/noArrayIndexKey: a button is its position in the list shown
                  key={`${actionsKey}:${i}`}
                  variant={i === 0 ? "soft" : "quiet"}
                  size="sm"
                  disabled={action.busy === true}
                  onClick={() => action.onClick()}
                >
                  {action.label}
                </Button>
              ))}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
