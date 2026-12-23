/** The decision model's connection as the page edits it: the provider, its address and key, and the key check. */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createDecisionClient,
  type DecisionFailure,
} from "../../../../../io/decision/decision-client";
import type { DecisionHealth } from "../../../../../settings/noticing/decision-health-settings";
import type { DecisionProvider } from "../../../../../settings/noticing/decision-key-settings";
import { useNotify } from "../../../../../ui/use-snapshot/use-notify";
import type { NoticingDeps } from "./noticing-section";

/** What the key row says: `unchecked` until a check is made of the key in use. */
export type KeyState = "checking" | "unchecked" | DecisionHealth["kind"];

const quotaIsOpen = (health: Readonly<DecisionHealth>): boolean =>
  health.resetsAt !== undefined && Date.parse(health.resetsAt) <= Date.now();

export function useDecisionConnection({
  settings,
  keys,
  health: healthStore,
  getFetch,
}: Pick<NoticingDeps, "settings" | "keys" | "health" | "getFetch">) {
  useNotify(settings.subscribe);
  useNotify(keys.subscribe);
  const { provider, address, accepted } = settings.get();
  const health = useSyncExternalStore(healthStore.subscribe, healthStore.current);
  const [checking, setChecking] = useState(false);
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  // The last answer and a running check belong to the connection they were asked on.
  function forgetAnswer(): void {
    running.current?.abort();
    setChecking(false);
    healthStore.set({ kind: "ok" });
  }

  async function check(): Promise<void> {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setChecking(true);
    let failure: DecisionFailure | null;
    try {
      const client = createDecisionClient(
        { provider, address: settings.get().address[provider], key: keys.get()[provider] },
        { fetch: await getFetch?.() },
      );
      const answer = await client.check(controller.signal);
      failure = "kind" in answer ? answer : null;
    } catch {
      failure = { kind: "unreachable" };
    }
    if (controller.signal.aborted) return;
    setChecking(false);
    // A used-up quota answers for a key the provider knows; no answer says nothing about the key.
    if (failure?.kind !== "unreachable") {
      settings.setAccepted(provider, failure?.kind !== "refused");
    }
    healthStore.set(failure ?? { kind: "ok" });
  }

  const answered = health.kind === "ok" || quotaIsOpen(health) ? null : health;
  const state: KeyState = checking
    ? "checking"
    : (answered?.kind ?? (accepted[provider] ? "ok" : "unchecked"));

  return {
    provider,
    address: address[provider],
    apiKey: keys.get()[provider],
    accepted: accepted[provider],
    state,
    resetsAt: answered?.resetsAt,
    pickProvider(next: DecisionProvider): void {
      forgetAnswer();
      settings.setProvider(next);
    },
    saveAddress(next: string): void {
      if (next === settings.get().address[provider]) return;
      forgetAnswer();
      settings.setAddress(provider, next);
    },
    saveKey(next: string): void {
      if (next === keys.get()[provider]) return;
      forgetAnswer();
      settings.setKey(provider, next);
    },
    check,
  };
}

export type DecisionConnectionView = ReturnType<typeof useDecisionConnection>;
