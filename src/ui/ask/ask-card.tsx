/** An Ask's card in the Ask window: its answer area, and its prompt for the window's head; the session owns when it closes. */

import "./ask-card.css";
import { type Ref, useLayoutEffect, useRef, useState } from "react";
import type { AskAnswer, AskFrame } from "../../io/chat/push/push-frames";
import { t } from "../i18n";
import { markClipped } from "../scroll-fade/scroll-fade";
import { entryMarkdown } from "../threads/window/entry-markdown";
import { AnswerArea, type AnswerAreaHandle } from "./answer-area";
import { useSecondsLeft } from "./countdown";

/**
 * The card keeps its picks, draft and focus while its Ask stays the same; a changed Ask, or a set after its answer went
 * out, clears the send state and its error.
 */
export function AskCard({
  frame,
  promptId,
  onAnswer,
  ref,
}: {
  frame: AskFrame;
  promptId: string;
  /** Sends the Answer; false keeps the card with the reason it was not sent. */
  onAnswer(answer: AskAnswer): boolean;
  ref?: Ref<AnswerAreaHandle>;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(frame);
  if (seen !== frame) {
    setSeen(frame);
    if (sending || JSON.stringify(seen) !== JSON.stringify(frame)) {
      setSending(false);
      setError(null);
    }
  }
  return (
    <section className="yui-ask-card" aria-label={t("ask.label")}>
      <AnswerArea
        ref={ref}
        ask={frame.ask}
        promptId={promptId}
        error={error}
        sending={sending}
        onSend={(answer) => {
          setError(null);
          setSending(true);
          if (onAnswer({ ask_id: frame.ask.ask_id, ...answer })) return;
          setSending(false);
          setError(t("ask.not_sent"));
        }}
      />
    </section>
  );
}

/** An Ask's prompt as Markdown, heading its answer area from the Ask window's head; it marks itself while more of it sits below. */
export function AskPrompt({ frame, id, hidden }: { frame: AskFrame; id: string; hidden: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  // A render, a scroll and each tick of a deadline re-measure the clip.
  useSecondsLeft(frame.expires_at);
  useLayoutEffect(
    () => el.current?.replaceChildren(...entryMarkdown(frame.ask.prompt)),
    [frame.ask.prompt],
  );
  useLayoutEffect(() => {
    if (el.current) markClipped(el.current);
  });
  return (
    // biome-ignore lint/a11y/useSemanticElements: the prompt holds Markdown blocks, which a heading element may not
    <div
      ref={el}
      id={id}
      className="yui-ask-window__title yui-answer__prompt"
      role="heading"
      aria-level={3}
      hidden={hidden}
      onScroll={(e) => markClipped(e.currentTarget)}
    />
  );
}
