/** An Ask's card in the Ask window: single-question answer area or multi-question pager with batch Send; the session owns when it closes. */

import "./ask-card.css";
import clsx from "clsx";
import { type Ref, useImperativeHandle, useRef, useState } from "react";
import type { AskAnswer, QuestionAnswer } from "../../../../contract";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import { Button } from "../../../../ui/controls/button/button";
import { t } from "../../../../ui/i18n";
import { AnswerArea, type AnswerAreaHandle } from "./answer-area";
import { AskPrompt } from "./ask-prompt";

const ARROW = { prev: "m15 6-6 6 6 6", next: "m9 6 6 6-6 6" } as const;

export interface AskCardHandle {
  /** Toggles the choice at `index` on the shown question. */
  pick(index: number): void;
  /** Submits the answer when ready (guarded for multi-question batch Send). */
  send(): void;
  /** Steps within a multi-question Ask; returns true when handled so the card pager stays put. */
  stepQuestion?(delta: number): boolean;
}

interface AskCardProps {
  frame: AskFrame;
  promptId: string;
  /** Sends the Answer; false keeps the card with the reason it was not sent. */
  onAnswer(answer: AskAnswer): boolean;
  handle?: Ref<AskCardHandle>;
}

interface QuestionTracker {
  frame: AskFrame;
  snaps: Record<string, string>;
  gens: Record<string, number>;
}

function initTracker(frame: AskFrame): QuestionTracker {
  return {
    frame,
    snaps: Object.fromEntries(frame.ask.questions.map((q) => [q.id, JSON.stringify(q)])),
    gens: Object.fromEntries(frame.ask.questions.map((q) => [q.id, 0])),
  };
}

function nextTracker(prev: QuestionTracker, frame: AskFrame): QuestionTracker {
  const snaps = Object.fromEntries(frame.ask.questions.map((q) => [q.id, JSON.stringify(q)]));
  const gens = Object.fromEntries(
    frame.ask.questions.map((q) => {
      const same = Object.hasOwn(prev.snaps, q.id) && prev.snaps[q.id] === snaps[q.id];
      const gen = Object.hasOwn(prev.gens, q.id)
        ? same
          ? prev.gens[q.id]!
          : prev.gens[q.id]! + 1
        : 0;
      return [q.id, gen];
    }),
  );
  return { frame, snaps, gens };
}

function retainByGen(
  prev: Record<string, boolean>,
  frame: AskFrame,
  prevGens: Record<string, number>,
  nextGens: Record<string, number>,
): Record<string, boolean> {
  return Object.fromEntries(
    frame.ask.questions
      .filter((q) => Object.hasOwn(prev, q.id) && nextGens[q.id] === prevGens[q.id])
      .map((q) => [q.id, prev[q.id]!]),
  );
}

/**
 * The card keeps each question's picks, draft and focus while its content stays the same; a changed question resets its
 * own draft, and a set after an answer went out clears the send state and error.
 */
export function AskCard({ frame, promptId, onAnswer, handle }: AskCardProps) {
  const [status, setStatus] = useState<
    { stage: "idle" | "sending" } | { stage: "failed"; error: string }
  >({ stage: "idle" });
  const [qIndex, setQIndex] = useState(0);
  const [tracker, setTracker] = useState(() => initTracker(frame));
  const [readyById, setReadyById] = useState<Record<string, boolean>>({});
  const [dangerById, setDangerById] = useState<Record<string, boolean>>({});
  const areas = useRef(new Map<string, AnswerAreaHandle>());

  let gens = tracker.gens;
  if (tracker.frame !== frame) {
    const next = nextTracker(tracker, frame);
    gens = next.gens;
    setTracker(next);
    if (status.stage === "sending" || JSON.stringify(tracker.frame) !== JSON.stringify(frame)) {
      setStatus({ stage: "idle" });
    }
    setReadyById((prev) => retainByGen(prev, frame, tracker.gens, next.gens));
    setDangerById((prev) => retainByGen(prev, frame, tracker.gens, next.gens));
  }

  const { questions } = frame.ask;
  const multi = questions.length > 1;
  const activeQ = Math.min(qIndex, Math.max(0, questions.length - 1));
  if (activeQ !== qIndex) setQIndex(activeQ);

  function updateById(setter: typeof setReadyById, id: string, value: boolean): void {
    setter((prev) => {
      if (Object.hasOwn(prev, id) && prev[id] === value) return prev;
      return Object.fromEntries([
        ...Object.entries(prev).filter(([key]) => key !== id),
        [id, value],
      ]);
    });
  }

  function sendBatch(answers: Record<string, QuestionAnswer>): void {
    if (status.stage === "sending") return;
    setStatus({ stage: "sending" });
    if (onAnswer({ ask_id: frame.ask.ask_id, answers })) return;
    setStatus({ stage: "failed", error: t("ask.not_sent") });
  }

  function submitBatch(): void {
    if (status.stage === "sending") return;
    const entries: [string, QuestionAnswer][] = [];
    for (const q of questions) {
      const answer = areas.current.get(q.id)?.readAnswer();
      if (!answer) return;
      entries.push([q.id, answer]);
    }
    sendBatch(Object.fromEntries(entries));
  }

  function stepQuestion(delta: number): boolean {
    if (!multi) return false;
    setQIndex((now) => Math.max(0, Math.min(questions.length - 1, now + delta)));
    return true;
  }

  useImperativeHandle(handle, () => ({
    pick: (index) => {
      const q = questions[activeQ];
      if (q) areas.current.get(q.id)?.pick(index);
    },
    send: () => {
      if (multi) {
        submitBatch();
        return;
      }
      const q = questions[0];
      if (q) areas.current.get(q.id)?.send();
    },
    ...(multi ? { stepQuestion } : {}),
  }));

  if (!multi) {
    const q = questions[0]!;
    const gen = Object.hasOwn(gens, q.id) ? gens[q.id]! : 0;
    return (
      <section className="yui-ask-card" aria-label={t("ask.label")}>
        <AnswerArea
          key={`${q.id}:${gen}`}
          handle={(area) => {
            if (!area) return;
            areas.current.set(q.id, area);
            return () => void areas.current.delete(q.id);
          }}
          question={q}
          promptId={promptId}
          error={status.stage === "failed" ? status.error : null}
          sending={status.stage === "sending"}
          onSend={(answer) => sendBatch(Object.fromEntries([[q.id, answer]]))}
        />
      </section>
    );
  }

  const answeredCount = questions.filter(
    (q) => Object.hasOwn(readyById, q.id) && readyById[q.id],
  ).length;
  const allReady = answeredCount === questions.length;
  const anyDanger = questions.some((q) => Object.hasOwn(dangerById, q.id) && dangerById[q.id]);
  const sending = status.stage === "sending";

  return (
    <section className="yui-ask-card" aria-label={t("ask.label")}>
      <div className="yui-ask-qbar">
        <div className="yui-ask-qdots">
          {questions.map((q, i) => {
            const answered = Object.hasOwn(readyById, q.id) && readyById[q.id];
            return (
              <button
                key={q.id}
                type="button"
                className={clsx("yui-ask-qdot", answered && "is-answered")}
                aria-label={t("ask.question_label", { n: i + 1 })}
                aria-current={i === activeQ ? "step" : undefined}
                onClick={() => setQIndex(i)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="yui-ask-qbar__nav">
          <span className="yui-ask-qbar__count" aria-live="polite">
            {t("ask.question_label", { n: `${activeQ + 1}/${questions.length}` })}
          </span>
          {(["prev", "next"] as const).map((dir) => (
            <Button
              key={dir}
              variant="quiet"
              size="sm"
              iconOnly
              disabled={dir === "prev" ? activeQ <= 0 : activeQ >= questions.length - 1}
              aria-label={t(dir === "prev" ? "ask.question_prev" : "ask.question_next")}
              onClick={() => stepQuestion(dir === "prev" ? -1 : 1)}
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
          ))}
        </div>
      </div>

      {questions.map((q, i) => {
        const gen = Object.hasOwn(gens, q.id) ? gens[q.id]! : 0;
        const qPromptId = `${promptId}-q-${i}`;
        return (
          <div key={`${q.id}:${gen}`} className="yui-ask-qpanel" hidden={i !== activeQ}>
            <AskPrompt
              prompt={q.prompt}
              expiresAt={frame.expires_at}
              id={qPromptId}
              className="yui-ask-qprompt"
            />
            <AnswerArea
              handle={(area) => {
                if (!area) return;
                areas.current.set(q.id, area);
                return () => void areas.current.delete(q.id);
              }}
              question={q}
              promptId={qPromptId}
              error={null}
              sending={sending}
              hideSend
              onReadyChange={(ready) => updateById(setReadyById, q.id, ready)}
              onDangerChange={(danger) => updateById(setDangerById, q.id, danger)}
              onSend={submitBatch}
            />
          </div>
        );
      })}

      <div className="yui-ask-card__footer">
        <span className="yui-ask-send-meta__note">
          {t("ask.answered_progress", { done: answeredCount, total: questions.length })}
        </span>
        <Button
          variant={anyDanger ? "danger" : "primary"}
          className="yui-answer__send"
          disabled={!allReady || sending}
          onClick={submitBatch}
        >
          {allReady ? t("ask.send_all", { n: questions.length }) : t("ask.send")}
        </Button>
      </div>

      {status.stage === "failed" && (
        <p className="yui-answer__error" role="alert">
          {t("ask.send_failed", { error: status.error })}
        </p>
      )}
    </section>
  );
}
