/** An Ask's card in the Ask window: its answer area, and its prompt for the window's head; the session owns when it closes. */

import "./ask-card.css";
import { type Ref, useState } from "react";
import type { AskAnswer, AskFrame } from "../../io/chat/push/push-frames";
import { t } from "../i18n";
import { AnswerArea, type AnswerAreaHandle } from "./answer-area";

interface AskCardProps {
  frame: AskFrame;
  promptId: string;
  /** Sends the Answer; false keeps the card with the reason it was not sent. */
  onAnswer(answer: AskAnswer): boolean;
  handle?: Ref<AnswerAreaHandle>;
}

/**
 * The card keeps its picks, draft and focus while its Ask stays the same; a changed Ask, or a set after its answer went
 * out, clears the send state and its error.
 */
export function AskCard({ frame, promptId, onAnswer, handle }: AskCardProps) {
  const [status, setStatus] = useState<
    { stage: "idle" | "sending" } | { stage: "failed"; error: string }
  >({ stage: "idle" });
  const [seen, setSeen] = useState(frame);
  if (seen !== frame) {
    setSeen(frame);
    if (status.stage === "sending" || JSON.stringify(seen) !== JSON.stringify(frame)) {
      setStatus({ stage: "idle" });
    }
  }
  return (
    <section className="yui-ask-card" aria-label={t("ask.label")}>
      <AnswerArea
        handle={handle}
        ask={frame.ask}
        promptId={promptId}
        error={status.stage === "failed" ? status.error : null}
        sending={status.stage === "sending"}
        onSend={(answer) => {
          setStatus({ stage: "sending" });
          if (onAnswer({ ask_id: frame.ask.ask_id, ...answer })) return;
          setStatus({ stage: "failed", error: t("ask.not_sent") });
        }}
      />
    </section>
  );
}
