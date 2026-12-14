// The accounts that are running: their turns and Asks for outbound sends, and the port a run's client tools reach them through.
import type { Asks } from "../asks/asks.js";
import type { QuestionClient } from "../asks/questions.js";
import { DEFAULT_ACCOUNT_ID } from "../channel/account.js";
import type { ClientToolPort } from "../tools/register.js";
import type { Turns } from "../turns/turns.js";

export type RunningAccount = {
  turns: Turns;
  asks: Asks;
  questions: QuestionClient;
  log?: { warn?: (message: string) => void };
  tools: ClientToolPort;
};

const running = new Map<string, RunningAccount>();

/** Makes the account reachable; the returned function withdraws it. */
export function track(accountId: string, account: RunningAccount): () => void {
  running.set(accountId, account);
  return () => {
    if (running.get(accountId) === account) running.delete(accountId);
  };
}

export function runningAccount(accountId: string | null | undefined): RunningAccount | undefined {
  return running.get(accountId ?? DEFAULT_ACCOUNT_ID);
}
