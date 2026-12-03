/** Maps a stored signal record to the source line History draws for it. */
import type { SourceLine } from "../../io/bridge/message/message-bridge";
import type { SignalRecord } from "../../io/chat/conversation/signal-history-store";

/** A stored signal record as the line History draws for it. */
export function sourceLineOf(record: SignalRecord): SourceLine {
  return {
    delivery: record.delivery,
    source: record.source,
    text: record.label ?? record.event_type,
  };
}
