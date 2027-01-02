/** The decision model's connection as the page edits it: the provider, its address and key, and the key check. */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createDecisionCheck } from "../../../../../io/decision/decision-check";
import {
  type DecisionHealth,
  effectiveHealth,
} from "../../../../../settings/noticing/decision-health-settings";
import type { DecisionProvider } from "../../../../../settings/noticing/decision-key-settings";
import { noticingTiming } from "../../../../../settings/noticing/noticing-timing-settings";
import { useNotify } from "../../../../../ui/use-snapshot/use-notify";
import type { NoticingDeps } from "./noticing-deps";

/** What the row says of the key: `unchecked` until a check is made of the key in use. */
export type KeyState = "checking" | "unchecked" | DecisionHealth["kind"];

export function useDecisionConnection({
  settings,
  keys,
  health: healthStore,
  timing,
  getFetch,
}: Pick<NoticingDeps, "settings" | "keys" | "health" | "timing" | "getFetch">) {
  useNotify(settings.subscribe);
  useNotify(keys.subscribe);
  const { provider, address, accepted } = settings.get();
  const health = useSyncExternalStore(healthStore.subscribe, healthStore.current);
  const [checking, setChecking] = useState(false);
  // The typed key is not the saved one, so the last answer says nothing about it.
  const [edited, setEdited] = useState(false);
  const running = useRef<AbortController | null>(null);
  const checkDecision = createDecisionCheck({
    settings,
    keys,
    health: healthStore,
    timeoutMs: () => noticingTiming(timing.get()).response_timeout_ms,
    getFetch,
  });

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
    await checkDecision.check(provider, controller.signal);
    if (controller.signal.aborted) return;
    setChecking(false);
  }

  const answered = effectiveHealth(health, Date.now()).kind === "ok" ? null : health;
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
    edited,
    editKey: () => setEdited(true),
    pickProvider(next: DecisionProvider): void {
      setEdited(false);
      forgetAnswer();
      settings.setProvider(next);
    },
    saveAddress(next: string): void {
      if (next === settings.get().address[provider]) return;
      forgetAnswer();
      settings.setAddress(provider, next);
    },
    saveKey(next: string): void {
      setEdited(false);
      if (next === keys.get()[provider]) return;
      forgetAnswer();
      settings.setKey(provider, next);
    },
    check,
  };
}

export type DecisionConnectionView = ReturnType<typeof useDecisionConnection>;
