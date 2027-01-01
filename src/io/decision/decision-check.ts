/** A decision-model key check and the stores its answer is written to. */

import type { DecisionHealthSettingsStore } from "../../settings/noticing/decision-health-settings";
import type {
  DecisionKeySettings,
  DecisionProvider,
} from "../../settings/noticing/decision-key-settings";
import type { NoticingSettingsStore } from "../../settings/noticing/noticing-settings";
import { createDecisionClient, type DecisionFailure } from "./decision-client";

export interface DecisionCheckDeps {
  settings: Pick<NoticingSettingsStore, "get" | "reloadFromStorage" | "setAccepted">;
  keys: Pick<DecisionKeySettings, "get" | "reloadFromStorage">;
  health: Pick<DecisionHealthSettingsStore, "set">;
  /** The response limit read when the client is made. */
  timeoutMs: () => number;
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
}

export function createDecisionCheck(deps: DecisionCheckDeps) {
  const { settings, keys, health } = deps;

  async function check(provider: DecisionProvider, signal?: AbortSignal): Promise<void> {
    const sent = {
      address: settings.get().address[provider],
      key: keys.get()[provider],
    };
    let failure: DecisionFailure | null;
    try {
      const client = createDecisionClient(
        { provider, address: sent.address, key: sent.key },
        { fetch: await deps.getFetch?.(), timeoutMs: deps.timeoutMs() },
      );
      const answer = await client.check(signal);
      failure = "kind" in answer ? answer : null;
    } catch {
      failure = { kind: "unreachable" };
    }
    if (signal?.aborted) return;
    settings.reloadFromStorage();
    keys.reloadFromStorage();
    // An answer counts only for the key and address that were sent; another window may have changed them.
    if (settings.get().address[provider] !== sent.address || keys.get()[provider] !== sent.key) {
      return;
    }
    // A used-up quota answers for a key the provider knows; no answer says nothing about the key.
    if (failure?.kind !== "unreachable") {
      settings.setAccepted(provider, failure?.kind !== "refused");
    }
    health.set(failure ?? { kind: "ok" });
  }

  return { check };
}
