/** What a finished turn leaves behind: repeat notes, spent rows and the Threads she spoke about. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { Logger } from "../../../logger";
import type { SpeakingReasonsSettings } from "../../../settings/noticing/speaking-reasons-settings";
import type { WindowNow } from "./moments";
import { createRepeatGuard, type RepeatGuard } from "./no-repeat";

export interface WaitingThread {
  id: string;
  title: string;
  /** Epoch ms of the Thread's last change; a newer change is a new waiting Thread. */
  updatedAt: number;
}

export const threadKey = (thread: WaitingThread): string => `${thread.id}\n${thread.updatedAt}`;

export function windowOfPayload(value: unknown): WindowNow | null {
  if (value === null || typeof value !== "object") return null;
  const { app, title } = value as { app?: unknown; title?: unknown };
  if (typeof app !== "string" || typeof title !== "string") return null;
  return { app, title };
}

export function earlierOfPayload(
  value: unknown,
): { app: string; title: string; day: string } | null {
  const window = windowOfPayload(value);
  const day =
    value !== null && typeof value === "object" ? (value as { day?: unknown }).day : undefined;
  return window && typeof day === "string" ? { ...window, day } : null;
}

function noticedReasonOf(env: unknown): string | null {
  if (env === null || typeof env !== "object") return null;
  const raw = env as BusEnvelope;
  if (raw.event_name !== "proactive.noticed" || raw.source !== "noticing") return null;
  const reason = raw.payload?.reason;
  return typeof reason === "string" && reason !== "" ? reason : null;
}

const missedKey = (ts: number, reason: string): string => `${ts}|${reason}`;

export function createFinishedTurn(deps: {
  now: () => number;
  log: Logger;
  reasons: () => SpeakingReasonsSettings;
  currentWindow: () => WindowNow | null;
  spendReason?: (id: string) => void;
}) {
  const repeat: RepeatGuard = createRepeatGuard();
  const spokenThreads = new Set<string>();
  const missedThreads = new Map<string, readonly string[]>();

  function forgetMissed(env: BusEnvelope, reason: string): void {
    const key = missedKey(env.ts, reason);
    const ids = missedThreads.get(key);
    if (!ids) return;
    for (const id of ids) spokenThreads.add(id);
    missedThreads.delete(key);
  }

  return {
    repeat,
    /** Waiting Threads she has not spoken about in a missed turn. */
    waiting(threads: readonly WaitingThread[]): WaitingThread[] {
      return threads.filter((thread) => !spokenThreads.has(threadKey(thread)));
    },
    rememberMissed(ts: number, reason: string, threadKeys: readonly string[]): void {
      missedThreads.set(missedKey(ts, reason), [...threadKeys]);
    },
    onTurnSpoken(env: BusEnvelope, spokeText: boolean): void {
      const entries: { reason: string; env: BusEnvelope }[] = [];
      const top = noticedReasonOf(env);
      if (top !== null) entries.push({ reason: top, env });
      const waited = env.payload?.waited;
      if (Array.isArray(waited)) {
        for (const member of waited) {
          const reason = noticedReasonOf(member);
          if (reason !== null) entries.push({ reason, env: member as BusEnvelope });
        }
      }
      for (const { reason } of entries) {
        deps.log.warn("reason_ended", { reason, outcome: spokeText ? "spoken" : "silent" });
      }
      for (const { reason, env: member } of entries) {
        const row = deps.reasons().entries.find((item) => item.id === reason);
        if (row) {
          const window = windowOfPayload(member.payload?.window) ??
            deps.currentWindow() ?? { app: "", title: "" };
          repeat.note(row, window, deps.now());
        }
        if (!spokeText) continue;
        if (reason === "missed") forgetMissed(member, reason);
        if (row?.once === true) deps.spendReason?.(row.id);
      }
    },
    clear(): void {
      repeat.clear();
      spokenThreads.clear();
      missedThreads.clear();
    },
  };
}
