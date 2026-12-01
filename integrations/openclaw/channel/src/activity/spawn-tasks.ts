// The task each session handed to `sessions_spawn`, kept until the sub-agent it started is announced.
type Pending = { sessionKey: string; toolCallId: string | undefined; task: string };

export class SpawnTasks {
  private readonly pending: Pending[] = [];

  /** A `sessions_spawn` call is starting; a call with no task text leaves nothing to remember. */
  note(sessionKey: string, toolCallId: string | undefined, params: Record<string, unknown>): void {
    if (typeof params.task === "string" && params.task.trim()) this.pending.push({ sessionKey, toolCallId, task: params.task });
  }

  /** The oldest task the session has not used yet; each task titles one sub-agent. */
  take(sessionKey: string | undefined): string | undefined {
    const index = this.pending.findIndex((entry) => entry.sessionKey === sessionKey);
    return index < 0 ? undefined : this.pending.splice(index, 1)[0].task;
  }

  /** The call ended; a task it left unused belongs to a spawn that started nothing. */
  settle(toolCallId: string | undefined): void {
    const index = this.pending.findIndex((entry) => toolCallId !== undefined && entry.toolCallId === toolCallId);
    if (index >= 0) this.pending.splice(index, 1);
  }
}
