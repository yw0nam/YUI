/** A Plugin request: the user's Allow for an agent to add, update or remove a plugin, held in the window's Ask queue until the host's work ends. */

import type {
  PluginDecision,
  PluginOutcome,
  PluginRequestDecision,
  PluginRequestFrame,
  RequestPlugin,
} from "../../../../io/chat/tools/run/plugin-request-frame";
import { ASK_LINGER_MS } from "../../../../io/chat/tools/run/settings-request-frame";
import type { AskOwner, AskQueue } from "./ask-queue";

/** How long the card waits from its arrival. */
const WAIT_MS = 60_000;
/** How long a card whose change succeeded stays before it leaves. */
const DONE_MS = 1_200;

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
  asks: Pick<AskQueue, "put" | "remove">;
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
      const linger = (phase: "done" | "expired" | "stopped", ms: number): void => {
        deps.asks.put(owner, { ...frame, phase });
        setTimeout(() => deps.asks.remove(owner), ms);
      };
      let settled = false;
      // A failed card stays until the user dismisses it.
      const settle = (outcome: PluginOutcome): void => {
        if (settled) return;
        settled = true;
        if (outcome.ok) linger("done", DONE_MS);
        else
          deps.asks.put(owner, {
            ...frame,
            phase: "failed",
            reason: outcome.reason,
            ...(outcome.code ? { code: outcome.code } : {}),
          });
      };
      const owner: AskOwner<PluginRequestDecision> = {
        waitMs: WAIT_MS,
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
        // Done ends the loop of a put after dispose, and keeps an answered card from turning expired.
        expired: () => {
          if (done) return;
          finish("no answer");
          linger("expired", ASK_LINGER_MS);
        },
      };
      const stop = (): void => {
        finish("no answer");
        linger("stopped", ASK_LINGER_MS);
      };
      signal.addEventListener("abort", stop);
      deps.asks.put(owner, frame);
    });
}
