/** The reminders that wait for her return: the newest five turns, handed over as one line. */

import type { RenderSegment } from "../../io/chat/websocket/websocket-frames";

const LIMIT = 5;

export interface WaitingReminders {
  /** Keeps a frame's segments with its turn's; returns the oldest turn when it had to go. */
  add(turnId: string, segments: readonly RenderSegment[]): string | undefined;
  /** The backend closed the turn, so nothing more of it comes. */
  end(turnId: string): void;
  /** Hands over everything that waits, under the newest turn; `ended` once that turn was closed. */
  take(): { turnId: string; segments: RenderSegment[]; ended: boolean } | null;
}

export function createWaitingReminders(): WaitingReminders {
  const turns = new Map<string, { segments: RenderSegment[]; ended: boolean }>();
  return {
    add(turnId, segments) {
      const kept = turns.get(turnId) ?? { segments: [], ended: false };
      kept.segments.push(...segments);
      turns.set(turnId, kept);
      if (turns.size <= LIMIT) return undefined;
      const [oldest] = turns.keys();
      turns.delete(oldest);
      return oldest;
    },
    end(turnId) {
      const kept = turns.get(turnId);
      if (kept) kept.ended = true;
    },
    take() {
      const newest = [...turns].at(-1);
      if (!newest) return null;
      const segments = [...turns.values()].flatMap((turn) => turn.segments);
      turns.clear();
      return { turnId: newest[0], segments, ended: newest[1].ended };
    },
  };
}
