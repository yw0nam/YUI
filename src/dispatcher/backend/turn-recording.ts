/** Records a sent turn into the transcript, the sent-context history, and the turn-record log. */
import type { ChatHistoryEntry } from "../../io/chat/conversation/chat-history-store";
import {
  type ContextHistoryEntry,
  redactClientContext,
} from "../../io/chat/conversation/context-history";
import type { SignalRecord } from "../../io/chat/conversation/signal-history-store";
import { buildTurnRecord, type TurnRecord } from "../../io/chat/record/turn-record-log";
import type { Logger } from "../../logger";
import type { buildContext } from "./context-builder";

export interface TurnRecordingDeps {
  /** Integrated conversation transcript — append after completely successful turn in both protocol modes, unless a reset opened a new session meanwhile (sessionToken). */
  transcript?: {
    append(e: ChatHistoryEntry): void;
    sessionToken(): string;
  };
  /** Per-turn signal records — one row per signal group the turn's trigger carried. */
  signalHistory?: { append(records: SignalRecord[]): void };
  /** Local sent-context history, appended only after the turn is confirmed successful. */
  contextHistory?: { append(entry: ContextHistoryEntry): void };
  /** Turn-record JSONL sink — best-effort disk log for speak-rate/suppression analysis. */
  appendTurnRecord?: (record: TurnRecord) => void;
  /** The preset a turn's reply was addressed to, when its turn called address_character. */
  addressedTo?: (turnId: string) => string | undefined;
}

export interface SentTurn {
  eventName: string;
  userText: string | undefined;
  /** The dispatcher turn these halves belong to — names the transcript entry and the signal records. */
  turnId: string;
  clientContext: Awaited<ReturnType<typeof buildContext>>["clientContext"];
  startSessionToken: string | undefined;
  /** The reply to append as the assistant entry; omitted when the reply is recorded elsewhere. */
  assistantText?: string;
  spokeText: boolean;
  /** Touches the transcript only for a turn that has user text, so a session reset logs nothing without it. */
  userHalfOnly?: boolean;
  /** The unified chat window's send id when the user text was routed from there. */
  sendId?: string;
}

export function recordSentTurn(deps: TurnRecordingDeps, log: Logger, turn: SentTurn): void {
  const { transcript } = deps;
  const { eventName, userText, clientContext, startSessionToken, assistantText, turnId } = turn;
  // Appended only while the session that started the turn is still running, so a reset-away turn stays out of the new replay.
  if (transcript && (!turn.userHalfOnly || userText !== undefined)) {
    if (transcript.sessionToken() === startSessionToken) {
      if (userText !== undefined) {
        transcript.append({
          role: "user",
          text: userText,
          ts: Date.now(),
          ...(clientContext.trigger.guide ? { guide: clientContext.trigger.guide } : {}),
          ...(turn.sendId ? { send_id: turn.sendId } : {}),
          ...(clientContext.trigger.mention === "everyone" ? { mention: "everyone" as const } : {}),
        });
      }
      // A reply the turn never spoke ([SILENT]) is not transcript text.
      if (turn.spokeText && assistantText) {
        const to = deps.addressedTo?.(turnId);
        transcript.append({
          role: "assistant",
          text: assistantText,
          ts: Date.now(),
          turn_id: turnId,
          ...(to ? { to } : {}),
        });
      }
    } else {
      log.info("transcript_skipped", { reason: "session_reset", event_name: eventName });
    }
  }
  // Signal records are not conversation: the session token and userHalfOnly do not gate them.
  const groups = clientContext.trigger.signals;
  if (Array.isArray(groups) && groups.length > 0) {
    deps.signalHistory?.append(
      groups.map(
        (group): SignalRecord => ({
          turn_id: turnId,
          event_id: group.envelope.event_id,
          source: group.envelope.source,
          event_type: group.envelope.event_type,
          label: group.envelope.label ?? null,
          delivery: group.envelope.delivery,
          ts: Date.now(),
          said: turn.spokeText && assistantText ? assistantText : null,
          occurred_at: group.envelope.occurred_at,
        }),
      ),
    );
  }
  const storedContext = redactClientContext(clientContext);
  // Ungated on purpose: a capped diagnostic log of what was sent, with no session concept and no replay.
  deps.contextHistory?.append({
    ts: Date.now(),
    event_name: eventName,
    trigger_kind: clientContext.trigger.kind,
    client_context: storedContext,
  });
  try {
    deps.appendTurnRecord?.(
      buildTurnRecord({
        ts: Date.now(),
        event_name: eventName,
        trigger_kind: clientContext.trigger.kind,
        client_context: storedContext,
        spoke_text: turn.spokeText,
      }),
    );
  } catch (err) {
    log.debug("turn_record_append_failed", { error: String(err) });
  }
}
