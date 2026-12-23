/** The Voice tuning section: the active provider's synthesis parameters, stored per character. */

import { useSyncExternalStore } from "react";
import { ttsProviderOf } from "../../../../../config/tts-provider";
import type { EndpointsConfig, TtsProviderName } from "../../../../../contract";
import { TTS_ADAPTERS } from "../../../../../io/voice/tts-providers/tts-adapters";
import type { TtsParamSchema } from "../../../../../io/voice/tts-providers/tts-provider-adapter";
import type { Logger } from "../../../../../logger";
import type { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import type { TtsParamsSettingsStore } from "../../../../../settings/voice/tts-params/tts-params-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { Slider } from "../../../../../ui/controls/slider";
import { t } from "../../../../../ui/i18n";
import { NumberRow } from "../../sections/number-row/number-row";
import { SectionHead } from "../../sections/section-head/section-head";

interface TuningSectionProps {
  store: Pick<TtsParamsSettingsStore, "current" | "subscribe" | "setParam" | "resetProvider">;
  endpointsSettings: Pick<ReturnType<typeof createEndpointsSettings>, "subscribe">;
  getEndpoints?: () => EndpointsConfig | null;
  log: Logger;
}

/** Two decimals, minus a trailing zero: 1 → "1.0", 1.25 → "1.25". */
function formatValue(value: number): string {
  const text = value.toFixed(2);
  return text.endsWith("0") ? text.slice(0, -1) : text;
}

interface TuningRowProps {
  provider: string;
  name: string;
  schema: TtsParamSchema;
  value: number;
  store: TuningSectionProps["store"];
  log: Logger;
}

function TuningRow({ provider, name, schema, value, store, log }: TuningRowProps) {
  const label = t(`voice_tuning.${name}.label`);
  const sub = t(`voice_tuning.${name}.sub`);
  if (schema.maximum !== undefined) {
    return (
      <div className="yui-gain">
        <div className="yui-gain__head">
          <span className="yui-gain__label">{label}</span>
          <span className="yui-gain__value">{formatValue(value)}</span>
        </div>
        <span className="yui-gain__sub">{sub}</span>
        <Slider
          label={label}
          valueText={formatValue(value)}
          min={schema.minimum}
          max={schema.maximum}
          step={schema.type === "integer" ? 1 : 0.05}
          value={value}
          onValueChange={(next) => store.setParam(provider, name, next)}
          onValueCommitted={(next) =>
            log.info("tts_param_change", { provider, param: name, value: next })
          }
        />
      </div>
    );
  }
  return (
    <NumberRow
      id={`yui-tuning-${name}`}
      label={label}
      sub={sub}
      min={schema.minimum}
      value={value}
      commit={(next) => {
        if (next === null || next < schema.minimum) return;
        const stored = schema.type === "integer" ? Math.round(next) : next;
        store.setParam(provider, name, stored);
        log.info("tts_param_change", { provider, param: name, value: stored });
      }}
    />
  );
}

export function TuningSection({ store, endpointsSettings, getEndpoints, log }: TuningSectionProps) {
  const stored = useSyncExternalStore(store.subscribe, store.current);
  // One primitive snapshot: the provider and the server URL decide together what the section shows.
  const source = useSyncExternalStore(endpointsSettings.subscribe, () => {
    const endpoints = getEndpoints?.();
    return `${ttsProviderOf(endpoints ?? {})}\u0000${endpoints?.tts_base_url ?? ""}`;
  });
  const [provider, baseUrl] = source.split("\u0000") as [TtsProviderName, string];
  const adapter = TTS_ADAPTERS[provider];
  const properties = adapter.paramsSpec.properties;
  if (Object.keys(properties).length === 0 || baseUrl === "") return null;

  const values = adapter.effectiveParams(stored[provider]);
  const edited = Object.entries(properties).some(
    ([name, schema]) => values[name] !== schema.default,
  );
  return (
    <div className="yui-sec yui-tuning">
      <SectionHead
        title={t("voice_tuning.title")}
        note={t("voice_tuning.note", { provider: adapter.displayName })}
      >
        <Button
          variant="link"
          hidden={!edited}
          onClick={() => {
            store.resetProvider(provider);
            log.info("tts_params_reset", { provider });
          }}
        >
          {t("card.reset")}
        </Button>
      </SectionHead>
      <div className="yui-group">
        {Object.entries(properties).map(([name, schema]) => (
          <TuningRow
            key={name}
            provider={provider}
            name={name}
            schema={schema}
            value={values[name]}
            store={store}
            log={log}
          />
        ))}
      </div>
    </div>
  );
}
