/** The decision-model provider table, looked up by the connection's provider. */

import type { DecisionProvider } from "../../settings/noticing/decision-key-settings";
import { AlibabaDecisionAdapter } from "./alibaba";
import type { DecisionProviderAdapter } from "./decision-provider-adapter";
import { GoogleDecisionAdapter } from "./google";

export const DECISION_ADAPTERS: Record<DecisionProvider, DecisionProviderAdapter> = {
  google: new GoogleDecisionAdapter(),
  alibaba: new AlibabaDecisionAdapter(),
};
