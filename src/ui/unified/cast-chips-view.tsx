/** The head row as drawn: the recipient radio group, the drag grip and the window's close button. */

import { useSyncExternalStore } from "react";
import type { PresetEntry } from "../../settings/preset/active-preset";
import { Glyph } from "../glyph/glyph";
import { type Locale, t } from "../i18n";
import type { DrawStore } from "../react-root/draw-store";
import { usePrepended } from "../use-prepended/use-prepended";
import { avatarEl } from "./avatar";
import type { CastState } from "./cast-chips";
import { EVERYONE, type Mention } from "./targets";

export interface CastChipsDraw {
  cast: readonly PresetEntry[];
  /** The state of each open preset's line, by preset id. */
  states: Readonly<Record<string, CastState>>;
  checked: Mention | undefined;
  /** The recipients left enabled; undefined leaves every chip enabled. */
  allowed: ((mention: Mention) => boolean) | undefined;
  /** Changes on a locale switch, so the labels render again. */
  locale: Locale;
}

const CROSS_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "2",
  strokeLinecap: "round",
  "aria-hidden": "true",
} as const;

const CROSS_PATHS = '<path d="M6 6l12 12M18 6L6 18"/>';

const GRIP_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "currentColor",
  "aria-hidden": "true",
} as const;

const GRIP_PATHS =
  '<circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/>';

interface ChipProps {
  entry: PresetEntry;
  state: CastState;
  checked: boolean;
  disabled: boolean;
  tabIndex: number;
}

function Chip({ entry, state, checked, disabled, tabIndex }: ChipProps) {
  const { host } = usePrepended<HTMLButtonElement>(
    () => avatarEl(entry, 22),
    [entry.id, entry.thumbnail, entry.crop?.x, entry.crop?.y, entry.crop?.size],
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a chip button the row's chip CSS styles
    <button
      ref={host}
      type="button"
      className="yui-uc__chip"
      role="radio"
      data-id={entry.id}
      data-state={state}
      aria-checked={checked}
      disabled={disabled}
      tabIndex={tabIndex}
    >
      <span className="yui-uc__chip-name">{entry.name}</span>
      <span className="yui-uc__chip-dot" aria-hidden="true" />
    </button>
  );
}

interface EveryoneChipProps {
  checked: boolean;
  disabled: boolean;
  tabIndex: number;
}

function EveryoneChip({ checked, disabled, tabIndex }: EveryoneChipProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a chip button the row's chip CSS styles
    <button
      type="button"
      className="yui-uc__chip"
      role="radio"
      data-id={EVERYONE}
      aria-checked={checked}
      disabled={disabled}
      tabIndex={tabIndex}
    >
      <span className="yui-uc__chip-name">{t("unified.everyone")}</span>
    </button>
  );
}

interface CastChipsViewProps {
  store: DrawStore<CastChipsDraw>;
}

export function CastChipsView({ store }: CastChipsViewProps) {
  const { cast, states, checked, allowed } = useSyncExternalStore(store.subscribe, store.get);
  // The checked chip holds the tab stop; with none checked the first chip does.
  const stop =
    checked !== undefined && (checked === EVERYONE || cast.some((e) => e.id === checked))
      ? checked
      : (cast[0]?.id ?? EVERYONE);
  const enabled = (id: Mention): boolean => allowed === undefined || allowed(id);

  return (
    <>
      <div className="yui-uc__chips" role="radiogroup" aria-label={t("unified.recipients")}>
        {cast.map((entry) => (
          <Chip
            key={entry.id}
            entry={entry}
            state={states[entry.id]!}
            checked={checked === entry.id}
            disabled={!enabled(entry.id)}
            tabIndex={stop === entry.id ? 0 : -1}
          />
        ))}
        <EveryoneChip
          key={EVERYONE}
          checked={checked === EVERYONE}
          disabled={!enabled(EVERYONE)}
          tabIndex={stop === EVERYONE ? 0 : -1}
        />
      </div>
      {/* Keeps its width however many chips wrap beside it, so the window always has a grab target. */}
      <span className="yui-uc__grip">
        <Glyph attrs={GRIP_ATTRS} paths={GRIP_PATHS} />
      </span>
      <button type="button" className="yui-uc__close" aria-label={t("unified.close")}>
        <Glyph attrs={CROSS_ATTRS} paths={CROSS_PATHS} />
      </button>
    </>
  );
}
