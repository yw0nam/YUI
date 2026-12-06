/** An Ask prompt rendered as Markdown with scroll-fade clipping. */

import clsx from "clsx";
import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { useSecondsLeft } from "../../../../ui/countdown/use-seconds-left";
import { entryMarkdown } from "../../../../ui/markdown/entry-markdown";
import { RefMount } from "../../../../ui/ref-mount/ref-mount";
import { useScrollFade } from "../../../../ui/scroll-fade/use-scroll-fade";

interface AskPromptProps {
  prompt: string;
  expiresAt?: number;
  id: string;
  hidden?: boolean;
  className?: string;
}

export function AskPrompt({ prompt, expiresAt, id, hidden, className }: AskPromptProps) {
  const el = useRef<HTMLDivElement>(null);
  const fade = useScrollFade(clsx("yui-answer__prompt", className ?? "yui-ask-window__title"));
  // A render, a scroll and each tick of a deadline re-measure the clip.
  useSecondsLeft(expiresAt);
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
          host.replaceChildren(...entryMarkdown(prompt));
          return () => host.replaceChildren();
        }}
        deps={[prompt]}
      />
    </div>
  );
}
