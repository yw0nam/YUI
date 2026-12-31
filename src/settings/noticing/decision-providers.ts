/** What the app shows and links for each decision-model provider; its texts are the i18n keys `noticing.<provider>.*`. */

import type { DecisionProvider } from "./decision-key-settings";

interface DecisionProviderInfo {
  /** The company's name, the same in every language. */
  company: string;
  /** The model's public name, the same in every language. */
  model: string;
  /** The page that lists and makes keys. */
  keyUrl: string;
  /** Requests go to an address the user pastes. */
  needsAddress: boolean;
}

export const DECISION_PROVIDER_INFO: Record<DecisionProvider, DecisionProviderInfo> = {
  google: {
    company: "Google",
    model: "Gemini Decision 2",
    keyUrl: "https://aistudio.google.com/apikey",
    needsAddress: false,
  },
  alibaba: {
    company: "Alibaba Cloud",
    model: "Decision Model",
    keyUrl: "https://www.alibabacloud.com/help/en/model-studio/get-api-key",
    needsAddress: true,
  },
};

/** A provider as the user picks it: the company and its model. */
export function decisionModelName(provider: DecisionProvider): string {
  const { company, model } = DECISION_PROVIDER_INFO[provider];
  return `${company} · ${model}`;
}
