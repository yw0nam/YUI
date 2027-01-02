/** The Ask window's pager: "1/2" and the ‹ › arrows, each marked while a page it leads to runs low on time. */

import clsx from "clsx";
import { useLayoutEffect, useRef } from "react";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import { Button } from "../../../../ui/controls/button/button";
import { Glyph } from "../../../../ui/glyph/glyph";
import {
  BOLD_ICON_ATTRS,
  CHEVRON_LEFT_PATHS,
  CHEVRON_PATHS,
} from "../../../../ui/glyph/glyph-markup";
import { t } from "../../../../ui/i18n";
import { useArrowAlerts } from "./use-arrow-alerts";

interface AskPagerProps {
  frames: AskWindowFrame[];
  /** The shown page's index. */
  at: number;
  onGo(step: number): void;
}

export function AskPager({ frames, at, onGo }: AskPagerProps) {
  const alert = useArrowAlerts(frames, at);
  const arrows = { prev: useRef<HTMLButtonElement>(null), next: useRef<HTMLButtonElement>(null) };
  // An arrow that turns disabled under focus hands it to the other one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a page change is what can disable an arrow.
  useLayoutEffect(() => {
    const { prev, next } = arrows;
    const focused = document.activeElement;
    if (focused === prev.current && prev.current?.disabled) next.current?.focus();
    if (focused === next.current && next.current?.disabled) prev.current?.focus();
  }, [at]);
  return (
    <div className="yui-card-window__pager yui-ask-window__pager" hidden={frames.length < 2}>
      <span className="yui-card-window__count yui-ask-window__count" aria-live="polite">
        {`${at + 1}/${frames.length}`}
      </span>
      {(["prev", "next"] as const).map((dir) => {
        const low = dir === "prev" ? alert.before : alert.after;
        return (
          <Button
            key={dir}
            ref={arrows[dir]}
            variant="quiet"
            size="sm"
            iconOnly
            className={clsx("yui-card-window__arrow", low && "is-dot is-alert")}
            data-go={dir}
            disabled={dir === "prev" ? at <= 0 : at >= frames.length - 1}
            aria-label={t(low ? `ask_window.${dir}_low` : `ask_window.${dir}`)}
            onClick={() => onGo(dir === "prev" ? -1 : 1)}
          >
            <Glyph
              attrs={BOLD_ICON_ATTRS}
              paths={dir === "prev" ? CHEVRON_LEFT_PATHS : CHEVRON_PATHS}
            />
          </Button>
        );
      })}
    </div>
  );
}
