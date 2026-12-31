// Background runs of an account: runs with no client turn, keyed by run id or session key and tracked outside chat.open.
export type BackgroundRun = { chatId: string; turnId: string };

type Entry = BackgroundRun & {
  sessionKey?: string;
  lastAt: number;
  inFlight: number;
  settleTimer?: ReturnType<typeof setTimeout>;
};

// A background run with no tool or model call for 180 s is idle and expires.
export const IDLE_TTL_MS = 180_000;
// A background run whose tool call never ends still expires past this age.
export const MAX_INFLIGHT_TTL_MS = 600_000;
// How long a completed model call waits for another model or tool call before its run ends.
export const POST_MODEL_SETTLE_MS = 2_000;

export class BackgroundRuns {
  private readonly runs = new Map<string, Entry>();

  /** The turn id of `runKey`, minting one on first sight, counting the tool call in flight and refreshing its idle time. */
  startOrGet(runKey: string, chatId: string, sessionKey: string | undefined, mint: () => string, now = Date.now()): string {
    const existing = this.runs.get(runKey);
    if (existing) {
      this.cancelSettle(existing);
      existing.lastAt = now;
      existing.inFlight += 1;
      return existing.turnId;
    }
    const turnId = mint();
    this.runs.set(runKey, { chatId, sessionKey, turnId, lastAt: now, inFlight: 1 });
    return turnId;
  }

  /** A tool call of a tracked run started: holds the run open beyond the model-call settle. */
  markRunning(runKey: string, now = Date.now()): void {
    const match = this.findNewest((key, entry) => key === runKey || entry.sessionKey === runKey);
    if (!match) return;
    const [, entry] = match;
    this.cancelSettle(entry);
    entry.lastAt = now;
    entry.inFlight += 1;
  }

  /** A tool call of a tracked run ended: drops its in-flight count, never below zero. */
  markFinished(runKey: string, now = Date.now()): void {
    const match = this.findNewest((key, entry) => key === runKey || entry.sessionKey === runKey);
    if (!match) return;
    const [, entry] = match;
    entry.inFlight = Math.max(0, entry.inFlight - 1);
    entry.lastAt = now;
  }

  /** `runKey`'s tracked run, matched by key or by the session it started in; never mints. */
  get(runKey: string, now = Date.now()): BackgroundRun | undefined {
    const match = this.findNewest((key, entry) => key === runKey || entry.sessionKey === runKey);
    if (!match) return undefined;
    match[1].lastAt = now;
    return { chatId: match[1].chatId, turnId: match[1].turnId };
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

  /** A model call of a matching run started: refreshes its idle time and cancels any pending settle. */
  onModelCallStarted(runKeys: string[], sessionKeys: string[], now = Date.now()): void {
    const ids = new Set(runKeys);
    const sessions = new Set(sessionKeys);
    for (const [key, entry] of this.runs) {
      if (!matches(ids, sessions, key, entry)) continue;
      this.cancelSettle(entry);
      entry.lastAt = now;
    }
  }

  /**
   * A model call of a matching run ended. On error the runs pop now and are returned to end.
   * On completion each run with no tool in flight ends after `POST_MODEL_SETTLE_MS` through `onSettle`;
   * nothing is returned because no run ends yet.
   */
  onModelCallEnded(
    runKeys: string[],
    sessionKeys: string[],
    outcome: "completed" | "error",
    onSettle: (entry: BackgroundRun) => void,
    now = Date.now(),
  ): BackgroundRun[] {
    const ids = new Set(runKeys);
    const sessions = new Set(sessionKeys);
    if (outcome === "error") {
      const popped: BackgroundRun[] = [];
      for (const [key, entry] of [...this.runs]) {
        if (!matches(ids, sessions, key, entry)) continue;
        this.remove(key, entry);
        popped.push({ chatId: entry.chatId, turnId: entry.turnId });
      }
      return popped;
    }
    for (const [key, entry] of this.runs) {
      if (!matches(ids, sessions, key, entry)) continue;
      entry.lastAt = now;
      if (entry.inFlight > 0) continue;
      this.armSettle(key, entry, onSettle);
    }
    return [];
  }

  /** Removes and returns each run whose key or session is named, once. */
  popByRunOrSession(runIds: string[], sessionKeys: string[]): BackgroundRun[] {
    const ids = new Set(runIds);
    const sessions = new Set(sessionKeys);
    const popped: BackgroundRun[] = [];
    for (const [key, entry] of [...this.runs]) {
      if (!matches(ids, sessions, key, entry)) continue;
      this.remove(key, entry);
      popped.push({ chatId: entry.chatId, turnId: entry.turnId });
    }
    return popped;
  }

  /** Removes and returns the newest run of `sessionKey`, for an outbound reply it answers. */
  popForSession(sessionKey: string): string | undefined {
    const match = this.findNewest((key, entry) => key === sessionKey || entry.sessionKey === sessionKey);
    if (!match) return undefined;
    this.remove(match[0], match[1]);
    return match[1].turnId;
  }

  /** Removes and returns every run of `chatId`. */
  popChat(chatId: string): BackgroundRun[] {
    const popped: BackgroundRun[] = [];
    for (const [key, entry] of [...this.runs]) {
      if (entry.chatId !== chatId) continue;
      this.remove(key, entry);
      popped.push({ chatId: entry.chatId, turnId: entry.turnId });
    }
    return popped;
  }

  /** Removes and returns each run idle for at least `ttlMs`, or with a tool in flight for at least `maxInflightTtlMs`. */
  popExpired(now = Date.now(), ttlMs = IDLE_TTL_MS, maxInflightTtlMs = MAX_INFLIGHT_TTL_MS): BackgroundRun[] {
    const popped: BackgroundRun[] = [];
    for (const [key, entry] of [...this.runs]) {
      const age = now - entry.lastAt;
      const expired = entry.inFlight === 0 ? age >= ttlMs : age >= maxInflightTtlMs;
      if (!expired) continue;
      this.remove(key, entry);
      popped.push({ chatId: entry.chatId, turnId: entry.turnId });
    }
    return popped;
  }

  clear(): void {
    for (const entry of this.runs.values()) this.cancelSettle(entry);
    this.runs.clear();
  }

  private findNewest(matches: (key: string, entry: Entry) => boolean): [string, Entry] | undefined {
    let match: [string, Entry] | undefined;
    for (const item of this.runs) {
      if (!matches(item[0], item[1])) continue;
      if (!match || item[1].lastAt >= match[1].lastAt) match = item;
    }
    return match;
  }

  private armSettle(key: string, entry: Entry, onSettle: (entry: BackgroundRun) => void): void {
    this.cancelSettle(entry);
    const timer = setTimeout(() => {
      if (this.runs.get(key) !== entry) return;
      entry.settleTimer = undefined;
      if (entry.inFlight > 0) return;
      this.runs.delete(key);
      onSettle({ chatId: entry.chatId, turnId: entry.turnId });
    }, POST_MODEL_SETTLE_MS);
    timer.unref?.();
    entry.settleTimer = timer;
  }

  private cancelSettle(entry: Entry): void {
    if (entry.settleTimer === undefined) return;
    clearTimeout(entry.settleTimer);
    entry.settleTimer = undefined;
  }

  private remove(key: string, entry: Entry): void {
    this.cancelSettle(entry);
    this.runs.delete(key);
  }
}

function matches(ids: Set<string>, sessions: Set<string>, key: string, entry: Entry): boolean {
  return ids.has(key) || sessions.has(key) || (entry.sessionKey !== undefined && sessions.has(entry.sessionKey));
}
