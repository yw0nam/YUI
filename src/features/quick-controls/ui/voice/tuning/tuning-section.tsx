/** The voice tuning rows: the active provider's synthesis parameters, stored per character. */

import type { TtsParamSchema } from "../../../../../io/voice/tts-providers/tts-provider-adapter";
import type { Logger } from "../../../../../logger";
import { Button } from "../../../../../ui/controls/button/button";
import { Slider } from "../../../../../ui/controls/slider";
import { t } from "../../../../../ui/i18n";
import { NumberRow } from "../../sections/number-row/number-row";
import type { Tuning, TuningStore } from "./use-tuning";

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
