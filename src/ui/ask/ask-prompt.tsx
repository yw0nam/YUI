/** The Ask prompt that heads its answer area, drawn as Markdown in the Ask window's head. */

import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import type { AskFrame } from "../../io/chat/push/push-frames";
import { useSecondsLeft } from "../countdown/use-seconds-left";
import { entryMarkdown } from "../markdown/entry-markdown";
import { RefMount } from "../ref-mount/ref-mount";
import { useScrollFade } from "../scroll-fade/use-scroll-fade";

interface AskPromptProps {
  frame: AskFrame;
  id: string;
  hidden: boolean;
}

export function AskPrompt({ frame, id, hidden }: AskPromptProps) {
  const el = useRef<HTMLDivElement>(null);
  const fade = useScrollFade("yui-ask-window__title yui-answer__prompt");
  // A render, a scroll and each tick of a deadline re-measure the clip.
  useSecondsLeft(frame.expires_at);
  useLayoutEffect(() => {
    if (el.current) fade.measure(el.current);
  });
  return (
    // biome-ignore lint/a11y/useSemanticElements: the prompt holds Markdown blocks, which a heading element may not
    <div
      ref={el}
      id={id}
      className={fade.className}
      role="heading"
      aria-level={3}
      hidden={hidden}
      onScroll={(e) => flushSync(() => fade.measure(e.currentTarget))}
    >
      <RefMount
        className="yui-answer__prompt-body"
        mount={(host) => {
          host.replaceChildren(...entryMarkdown(frame.ask.prompt));
          return () => host.replaceChildren();
        }}
        deps={[frame.ask.prompt]}
      />
    </div>
  );
}
