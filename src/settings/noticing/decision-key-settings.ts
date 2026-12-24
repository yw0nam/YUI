/** Per-provider keys for the decision model, each on createApiKeySettings. */

import { createApiKeySettings } from "../backend/api-key-settings";

export type DecisionProvider = "google" | "alibaba";

export const DECISION_PROVIDERS: readonly DecisionProvider[] = ["google", "alibaba"];

export function createDecisionKeySettings() {
  const google = createApiKeySettings({ storageKey: "yui.decision-key.google" });
  const alibaba = createApiKeySettings({ storageKey: "yui.decision-key.alibaba" });

  return {
    google,
    alibaba,
    get(): Record<DecisionProvider, string> {
      return { google: google.get().apiKey, alibaba: alibaba.get().apiKey };
    },
    reloadFromStorage(): void {
      google.reloadFromStorage();
      alibaba.reloadFromStorage();
    },
    subscribe(cb: () => void): () => void {
      const offGoogle = google.subscribe(cb);
      const offAlibaba = alibaba.subscribe(cb);
      return () => {
        offGoogle();
        offAlibaba();
      };
    },
    dispose(): void {
      google.dispose();
      alibaba.dispose();
    },
  };
}

export type DecisionKeySettings = ReturnType<typeof createDecisionKeySettings>;
