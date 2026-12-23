/** The Ask window's pager: "1/2" and the ‹ › arrows, each marked while a page it leads to runs low on time. */

import clsx from "clsx";
import { useLayoutEffect, useRef } from "react";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import { Button } from "../../../../ui/controls/button/button";
import { t } from "../../../../ui/i18n";
import { useArrowAlerts } from "./ask-window-alert";

const ARROW = { prev: "m15 6-6 6 6 6", next: "m9 6 6 6-6 6" } as const;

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
    <div className="yui-ask-window__pager" hidden={frames.length < 2}>
      <span className="yui-ask-window__count" aria-live="polite">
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
            className={clsx("yui-ask-window__arrow", low && "is-alert") || undefined}
            data-go={dir}
            disabled={dir === "prev" ? at <= 0 : at >= frames.length - 1}
            aria-label={t(low ? `ask_window.${dir}_low` : `ask_window.${dir}`)}
            onClick={() => onGo(dir === "prev" ? -1 : 1)}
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
          </Button>
        );
      })}
    </div>
  );
}
