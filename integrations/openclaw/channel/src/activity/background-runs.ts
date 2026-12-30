// Background runs of an account: runs with no client turn, keyed by run id or session key and tracked outside chat.open.
export type BackgroundRun = { chatId: string; turnId: string };

type Entry = BackgroundRun & { sessionKey?: string; lastAt: number };

// A background run with no tool event for 180 s is idle and expires.
export const BACKGROUND_RUN_TTL_MS = 180_000;

export class BackgroundRuns {
  private readonly runs = new Map<string, Entry>();

  /** The turn id of `runKey`, minting one on first sight and refreshing its idle time. */
  startOrGet(runKey: string, chatId: string, sessionKey: string | undefined, mint: () => string, now = Date.now()): string {
    const existing = this.runs.get(runKey);
    if (existing) {
      existing.lastAt = now;
      return existing.turnId;
    }
    const turnId = mint();
    this.runs.set(runKey, { chatId, sessionKey, turnId, lastAt: now });
    return turnId;
  }

  /** `runKey`'s tracked run, matched by key or by the session it started in; never mints. */
  get(runKey: string, now = Date.now()): BackgroundRun | undefined {
    let match: Entry | undefined;
    for (const [key, entry] of this.runs) {
      if (key !== runKey && entry.sessionKey !== runKey) continue;
      if (!match || entry.lastAt >= match.lastAt) match = entry;
    }
    if (!match) return undefined;
    match.lastAt = now;
    return { chatId: match.chatId, turnId: match.turnId };
  }

  /** The newest background turn still running for `chatId`. */
  activeTurnForChat(chatId: string): string | undefined {
    let newest: Entry | undefined;
    for (const entry of this.runs.values()) {
      if (entry.chatId !== chatId) continue;
      if (!newest || entry.lastAt >= newest.lastAt) newest = entry;
    }
    return newest?.turnId;
  }

  /** Removes and returns each run whose key or session is named, once. */
  popByRunOrSession(runIds: string[], sessionKeys: string[]): BackgroundRun[] {
    const ids = new Set(runIds);
    const sessions = new Set(sessionKeys);
    const popped: BackgroundRun[] = [];
    for (const [key, entry] of [...this.runs]) {
      const matched = ids.has(key) || sessions.has(key) || (entry.sessionKey !== undefined && sessions.has(entry.sessionKey));
      if (!matched) continue;
      this.runs.delete(key);
      popped.push({ chatId: entry.chatId, turnId: entry.turnId });
    }
    return popped;
  }

  /** Removes and returns the newest run of `sessionKey`, for an outbound reply it answers. */
  popForSession(sessionKey: string): string | undefined {
    let match: [string, Entry] | undefined;
    for (const entry of this.runs) {
      const [key, run] = entry;
      if (key !== sessionKey && run.sessionKey !== sessionKey) continue;
      if (!match || run.lastAt >= match[1].lastAt) match = entry;
    }
    if (!match) return undefined;
    this.runs.delete(match[0]);
    return match[1].turnId;
  }

  /** Removes and returns every run of `chatId`. */
  popChat(chatId: string): BackgroundRun[] {
    const popped: BackgroundRun[] = [];
    for (const [key, entry] of [...this.runs]) {
      if (entry.chatId !== chatId) continue;
      this.runs.delete(key);
      popped.push({ chatId: entry.chatId, turnId: entry.turnId });
    }
    return popped;
  }

  /** Removes and returns the runs idle for at least `ttlMs`. */
  popExpired(now = Date.now(), ttlMs = BACKGROUND_RUN_TTL_MS): BackgroundRun[] {
    const popped: BackgroundRun[] = [];
    for (const [key, entry] of [...this.runs]) {
      if (now - entry.lastAt < ttlMs) continue;
      this.runs.delete(key);
      popped.push({ chatId: entry.chatId, turnId: entry.turnId });
    }
    return popped;
  }

  clear(): void {
    this.runs.clear();
  }
}
