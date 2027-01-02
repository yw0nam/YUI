/** Resolves the line she speaks when an Ask card opens, from the card's own text or silence token. */

import { oneLine } from "../../../io/chat/one-line";
import { isSilenceToken } from "../../../io/chat/stream/silence-token";
import { type AskWindowFrame, WHY_MAX } from "../../../io/chat/tools/run/settings-request-frame";

export type AskSpokenText =
  | { kind: "words"; text: string }
  | { kind: "silent" }
  | { kind: "fallback" };

/** The card's own line: a single question's prompt, a multi-question Ask's title, or a request's why. */
function rawText(frame: AskWindowFrame): string | undefined {
  if (frame.type !== "ask") return frame.why;
  return frame.ask.questions.length === 1 ? frame.ask.questions[0]?.prompt : frame.ask.title;
}

export function askSpokenText(frame: AskWindowFrame): AskSpokenText {
  const raw = rawText(frame);
  if (raw === undefined) return { kind: "fallback" };
  // Checked on the raw text, before oneLine strips a context tag that follows the token.
  if (isSilenceToken(raw)) return { kind: "silent" };
  const line = oneLine(raw);
  if (line === "") return { kind: "fallback" };
  return { kind: "words", text: [...line].slice(0, WHY_MAX).join("") };
}
