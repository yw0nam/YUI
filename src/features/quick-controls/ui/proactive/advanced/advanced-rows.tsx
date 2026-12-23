/** The rare rows of Talk first: the wait after a conversation, presence when idle, then the hourly limits. */

import { useState, useSyncExternalStore } from "react";
import {
  type GuardrailsSettingsStore,
  RATE_LIMIT_MAX,
  type RateLimitDefaults,
  type RateLimitOverrides,
} from "../../../../../settings/backend/guardrails-settings";
import type { ClampedIntSettingsStore } from "../../../../../settings/persisted-store";
import { t } from "../../../../../ui/i18n";
import { PROACTIVE_CAP_FIELDS, PROACTIVE_GAP_UNIT } from "../../constants";
import { NumberRow } from "../../sections/number-row/number-row";

export function GapRow({ store }: { store: ClampedIntSettingsStore }) {
  const ms = useSyncExternalStore(store.subscribe, () => store.get().value);
  return (
    <NumberRow
      id="yui-pacer-gap"
      label={t("reactions.pacer_gap_label")}
      min={0}
      max={180}
      unit={t(PROACTIVE_GAP_UNIT.suffixKey)}
      value={ms / PROACTIVE_GAP_UNIT.unitMs}
      commit={(typed) => store.set(Math.round(typed ?? 0) * PROACTIVE_GAP_UNIT.unitMs)}
    />
  );
}

export function PresenceRow({ store }: { store: ClampedIntSettingsStore }) {
  const ms = useSyncExternalStore(store.subscribe, () => store.get().value);
  const [changed, setChanged] = useState(false);
  return (
    <NumberRow
      id="yui-presence"
      label={t("reactions.presence_label")}
      hint={changed ? t("reactions.restart_hint") : undefined}
      min={10}
      max={3600}
      unit={t("reactions.seconds_suffix")}
      value={ms / 1000}
      commit={(typed) => {
        const next = Math.round(typed ?? 0) * 1000;
        const before = store.get().value;
        store.set(next);
        if (store.get().value !== before) setChanged(true);
      }}
    />
  );
}

/** The hourly caps, each showing its override, else the bundled default; an emptied field clears it. */
const CAPS: readonly { key: keyof RateLimitOverrides; id: string; labelKey: string }[] = [
  ...PROACTIVE_CAP_FIELDS.map(({ key, id, labelKey }) => ({ key, id, labelKey })),
  {
    key: "addressed_chain_max",
    id: "yui-rate-addressed",
    labelKey: "reactions.rate_addressed_label",
  },
];

export function LimitRows({
  store,
  defaults,
}: {
  store: GuardrailsSettingsStore;
  defaults: RateLimitDefaults | undefined;
}) {
  const overrides = useSyncExternalStore(store.subscribe, store.current);
  return CAPS.map((field) => {
    const effective =
      overrides[field.key] > 0 ? overrides[field.key] : (defaults?.[field.key] ?? 0);
    return (
      <NumberRow
        key={field.key}
        id={field.id}
        label={t(field.labelKey)}
        min={1}
        max={RATE_LIMIT_MAX}
        value={effective > 0 ? effective : null}
        commit={(typed) => store.set({ [field.key]: Math.round(typed ?? 0) })}
      />
    );
  });
}
