/** The Ask window's head: the kind's icon and tint, the shown card's title and 나중에, then her face, the time left and the pager; an Ask, whose title does not name her, adds her name. A press on it drags the window. */

import { type MouseEvent, type Ref, useLayoutEffect, useRef } from "react";
import {
  type AskWindowFrame,
  takesAnswer,
} from "../../../../io/chat/tools/run/settings-request-frame";
import { Button } from "../../../../ui/controls/button/button";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { t } from "../../../../ui/i18n";
import { RefMount } from "../../../../ui/ref-mount/ref-mount";
import { AskPrompt } from "../card/ask-prompt";
import { localAccessRequestTitle } from "../local-access-request/local-access-request-card";
import { pluginRequestTitle } from "../plugin-request/plugin-request-card";
import { settingsRequestTitle } from "../settings-request/settings-request-card";
import { askKind, KIND_ICON } from "./ask-kind";
import { AskPager } from "./ask-pager";
import { keyOf } from "./ask-window-store";
import { Countdown } from "./countdown";

interface PageTitleProps {
  frame: AskWindowFrame;
  id: string;
  hidden: boolean;
  warned: boolean;
  titleRef: Ref<HTMLDivElement> | undefined;
}

/** A page's title: a request's title, a 1-question Ask's prompt, or a multi-question Ask's heading. */
function PageTitle({ frame, id, hidden, warned, titleRef }: PageTitleProps) {
  if (frame.type === "ask") {
    if (frame.ask.questions.length === 1) {
      return (
        <AskPrompt
          prompt={frame.ask.questions[0]!.prompt}
          expiresAt={frame.expires_at}
          id={id}
          hidden={hidden}
          className="yui-card-window__title yui-ask-window__title"
        />
      );
    }
    return (
      <div id={id} className="yui-card-window__title yui-ask-window__title" hidden={hidden}>
        {frame.ask.title ?? t("ask.multi_title")}
      </div>
    );
  }
  return (
    <div
      ref={titleRef}
      className="yui-card-window__title yui-ask-window__title"
      tabIndex={-1}
      hidden={hidden}
    >
      {frame.type === "settings_request"
        ? settingsRequestTitle(frame)
        : frame.type === "plugin_request"
          ? pluginRequestTitle(frame)
          : localAccessRequestTitle(frame, warned)}
    </div>
  );
}

interface AskHeadProps {
  frames: AskWindowFrame[];
  /** The shown page's index. */
  at: number;
  /** Her name. */
  name: string;
  /** Her face, before her name. */
  face?: HTMLElement;
  /** The id of the title of the page at this index. */
  titleId(index: number): string;
  /** The page whose title takes the focus as it becomes the shown one. */
  focusKey: string | undefined;
  /** The keys of the command cards showing their allow-all warning. */
  warned: ReadonlySet<string>;
  onLater(): void;
  onGo(step: number): void;
  startDragging(): void;
}

export function AskHead({
  frames,
  at,
  name,
  face,
  titleId,
  focusKey,
  warned,
  onLater,
  onGo,
  startDragging,
}: AskHeadProps) {
  const shown = frames[at];
  const kind = shown && askKind(shown, warned.has(keyOf(shown)));

  const title = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (focusKey) title.current?.focus({ preventScroll: true });
  }, [focusKey]);

  function onMouseDown(event: MouseEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    if ((event.target as Element).closest("button")) return;
    startDragging();
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a press drags the OS window, as her plate does
    <div
      className="yui-card-window__head yui-ask-window__head"
      data-kind={kind}
      onMouseDown={onMouseDown}
    >
      <span className="yui-card-window__kind">
        {kind && <Icon name={KIND_ICON[kind]} size={60} />}
      </span>
      <div className="yui-card-window__titles">
        <div className="yui-card-window__title-row">
          {frames.map((frame, i) => {
            const key = keyOf(frame);
            return (
              <PageTitle
                key={key}
                frame={frame}
                id={titleId(i)}
                hidden={i !== at}
                warned={warned.has(key)}
                titleRef={i === at ? title : undefined}
              />
            );
          })}
          <Button
            variant="quiet"
            size="sm"
            className="yui-ask-window__later"
            hidden={!shown || !takesAnswer(shown)}
            onClick={onLater}
          >
            {t("ask_window.later")}
          </Button>
        </div>
        <div className="yui-card-window__meta">
          {face && (
            <RefMount
              className="yui-card-window__face"
              mount={(host) => {
                host.append(face);
                return () => face.remove();
              }}
              deps={[face]}
            />
          )}
          {shown?.type === "ask" && (
            <span className="yui-card-window__name" title={name}>
              {name}
            </span>
          )}
          {frames.map((frame, i) => (
            <span key={keyOf(frame)} className="yui-ask-window__time-slot" hidden={i !== at}>
              <Countdown expiresAt={takesAnswer(frame) ? frame.expires_at : undefined} />
            </span>
          ))}
          <AskPager frames={frames} at={at} onGo={onGo} />
        </div>
      </div>
    </div>
  );
}
