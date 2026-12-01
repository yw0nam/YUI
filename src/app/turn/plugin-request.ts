/** A Plugin request: the user's Allow for an agent to add, update or remove a plugin, shown in the Ask slot until the host's work ends. */

import type {
  PluginDecision,
  PluginOutcome,
  PluginRequestDecision,
  PluginRequestFrame,
  RequestPlugin,
} from "../../io/chat/tools/plugins/plugin-request-frame";
import type { AskOwner, AskQueue } from "./ask-queue";

export type { PluginDecision, RequestPlugin };

/** How long the card waits for the user once it shows. */
const SHOWN_MS = 60_000;
/** How long a card the turn stopped stays before it leaves. */
const STOPPED_MS = 2_200;
/** How long a failed card shows the host's reason before it leaves. */
const FAILED_MS = 2_600;

/** The bridge checks only a decision's type and id, so one from the popped window may hold anything. */
const wellFormed = ({ allow, secrets }: PluginRequestDecision): boolean =>
  typeof allow === "boolean" &&
  (secrets === undefined ||
    (typeof secrets === "object" &&
      secrets !== null &&
      !Array.isArray(secrets) &&
      Object.values(secrets).every((value) => typeof value === "string")));

const idle = (): void => {};

export function createPluginRequest(deps: {
  asks: Pick<AskQueue, "reserve" | "put" | "remove">;
  /** The character's name, as the card's title shows it. */
  name: () => string;
}): RequestPlugin {
  return (request, signal) =>
    new Promise((resolve) => {
      if (signal.aborted) {
        resolve({ decision: "no answer", settle: idle });
        return;
      }
      const frame: PluginRequestFrame = {
        type: "plugin_request",
        request_id: crypto.randomUUID(),
        name: deps.name(),
        ...request,
      };
      let done = false;
      const finish = (
        decision: PluginDecision,
        settle: (outcome: PluginOutcome) => void = idle,
      ) => {
        if (done) return;
        done = true;
        signal.removeEventListener("abort", stop);
        resolve({ decision, settle });
      };
      // Shows the card in `phase` for `ms`, then removes it.
      const linger = (phase: "failed" | "stopped", ms: number, reason?: string): void => {
        deps.asks.put(owner, { ...frame, phase, ...(reason === undefined ? {} : { reason }) });
        setTimeout(() => deps.asks.remove(owner), ms);
      };
      let settled = false;
      const settle = (outcome: PluginOutcome): void => {
        if (settled) return;
        settled = true;
        if (outcome.ok) deps.asks.remove(owner);
        else linger("failed", FAILED_MS, outcome.reason);
      };
      const owner: AskOwner<PluginRequestDecision> = {
        shownMs: SHOWN_MS,
        answer: (decision) => {
          if (!wellFormed(decision)) return false;
          if (!decision.allow) {
            finish("denied");
            return true;
          }
          const declared = new Set(frame.plugin.secrets.map((secret) => secret.name));
          const secrets = Object.fromEntries(
            Object.entries(decision.secrets ?? {}).filter(
              ([name, value]) => declared.has(name) && value !== "",
            ),
          );
          if (
            frame.plugin.secrets.some(
              (secret) => !secret.saved && !Object.hasOwn(secrets, secret.name),
            )
          ) {
            return false;
          }
          // The busy frame replaces the answered one in place, so the queue keeps the card.
          deps.asks.put(owner, { ...frame, phase: "busy" });
          finish({ secrets }, settle);
          return true;
        },
        expired: () => finish("no answer"),
      };
      const stop = (): void => {
        finish("no answer");
        linger("stopped", STOPPED_MS);
      };
      signal.addEventListener("abort", stop);
      if (!deps.asks.reserve(owner, frame)) finish("busy");
    });
}
