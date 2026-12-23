/** The voice tuning rows: the active provider's synthesis parameters, stored per character. */

import { useSyncExternalStore } from "react";
import { ttsProviderOf } from "../../../../../config/tts-provider";
import type { EndpointsConfig, TtsProviderName } from "../../../../../contract";
import { TTS_ADAPTERS } from "../../../../../io/voice/tts-providers/tts-adapters";
import type {
  TtsParamSchema,
  TtsParamValues,
  TtsProviderAdapter,
} from "../../../../../io/voice/tts-providers/tts-provider-adapter";
import type { Logger } from "../../../../../logger";
import type { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import type { TtsParamsSettingsStore } from "../../../../../settings/voice/tts-params/tts-params-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { Slider } from "../../../../../ui/controls/slider";
import { t } from "../../../../../ui/i18n";
import { NumberRow } from "../../sections/number-row/number-row";

type TuningStore = Pick<
  TtsParamsSettingsStore,
  "current" | "subscribe" | "setParam" | "resetProvider"
>;

export interface Tuning {
  provider: TtsProviderName;
  adapter: TtsProviderAdapter;
  properties: Record<string, TtsParamSchema>;
  values: TtsParamValues;
  edited: boolean;
}

/** The active provider's tuning, or null while no server is set or it takes no parameters. */
export function useTuning(
  store: TuningStore,
  endpointsSettings: Pick<ReturnType<typeof createEndpointsSettings>, "subscribe">,
  getEndpoints?: () => EndpointsConfig | null,
): Tuning | null {
  const stored = useSyncExternalStore(store.subscribe, store.current);
  // One primitive snapshot: the provider and the server URL decide together what the rows show.
  const source = useSyncExternalStore(endpointsSettings.subscribe, () => {
    const endpoints = getEndpoints?.();
    return `${ttsProviderOf(endpoints ?? {})}\u0000${endpoints?.tts_base_url ?? ""}`;
  });
  const [provider, baseUrl] = source.split("\u0000") as [TtsProviderName, string];
  if (baseUrl === "") return null;
  const adapter = TTS_ADAPTERS[provider];
  const properties = adapter.paramsSpec.properties;
  if (Object.keys(properties).length === 0) return null;
  const values = adapter.effectiveParams(stored[provider]);
  const edited = Object.entries(properties).some(
    ([name, schema]) => values[name] !== schema.default,
  );
  return { provider, adapter, properties, values, edited };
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
  store: TuningStore;
  log: Logger;
}

function TuningRow({ provider, name, schema, value, store, log }: TuningRowProps) {
  const label = t(`voice_tuning.${name}.label`);
  const sub = name === "length" || name === "num_steps" ? t(`voice_tuning.${name}.sub`) : null;
  if (schema.maximum !== undefined) {
    return (
      <div className="yui-gain">
        <div className="yui-gain__head">
          <span className="yui-gain__label">{label}</span>
          <span className="yui-gain__value">{formatValue(value)}</span>
        </div>
        {sub ? <span className="yui-gain__sub">{sub}</span> : null}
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
      sub={sub ?? undefined}
      min={schema.minimum}
      value={value}
      commit={(next) => {
        if (next === null || next < schema.minimum) return;
        const rounded = schema.type === "integer" ? Math.round(next) : next;
        store.setParam(provider, name, rounded);
        log.info("tts_param_change", { provider, param: name, value: rounded });
      }}
    />
  );
}

interface TuningRowsProps {
  tuning: Tuning;
  store: TuningStore;
  log: Logger;
}

export function TuningRows({ tuning, store, log }: TuningRowsProps) {
  const { provider, properties, values, edited } = tuning;
  return (
    <>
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
      <div className="yui-tuning__reset">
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
      </div>
    </>
  );
}
