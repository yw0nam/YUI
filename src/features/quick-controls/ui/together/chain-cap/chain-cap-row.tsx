/** The chain cap row: a number row over the bundled default. */

import { useSyncExternalStore } from "react";
import {
  type GuardrailsSettingsStore,
  RATE_LIMIT_MAX,
  type RateLimitDefaults,
} from "../../../../../settings/backend/guardrails-settings";
import { t } from "../../../../../ui/i18n";
import { CHAIN_CAP_FIELD } from "../../constants";
import { NumberRow } from "../../sections/number-row/number-row";

export function ChainCapRow({
  store,
  defaults,
}: {
  store: GuardrailsSettingsStore;
  defaults?: RateLimitDefaults;
}) {
  const override = useSyncExternalStore(store.subscribe, () => store.current().addressed_chain_max);
  const effective = override > 0 ? override : (defaults?.addressed_chain_max ?? 0);
  return (
    <NumberRow
      id={CHAIN_CAP_FIELD.id}
      label={t(CHAIN_CAP_FIELD.labelKey)}
      sub={t(CHAIN_CAP_FIELD.subKey)}
      min={1}
      max={RATE_LIMIT_MAX}
      value={effective > 0 ? effective : null}
      commit={(next) => store.set({ addressed_chain_max: Math.round(next ?? 0) })}
    />
  );
}
