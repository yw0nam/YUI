/** What the page shows for each decision-model provider; its texts are the i18n keys `noticing.<provider>.*`. */

import type { DecisionProvider } from "../../../../../settings/noticing/decision-key-settings";

interface ProviderInfo {
  /** The company's name, the same in every language. */
  company: string;
  /** The page that lists and makes keys. */
  keyUrl: string;
  /** Requests go to an address the user pastes. */
  needsAddress: boolean;
}

export const PROVIDER_INFO: Record<DecisionProvider, ProviderInfo> = {
  google: {
    company: "Google",
    keyUrl: "https://aistudio.google.com/apikey",
    needsAddress: false,
  },
  alibaba: {
    company: "Alibaba Cloud",
    keyUrl: "https://www.alibabacloud.com/help/en/model-studio/get-api-key",
    needsAddress: true,
  },
};
