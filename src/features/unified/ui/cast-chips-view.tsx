/** The head row as drawn: the recipient radio group, the drag grip and the window's close button. */

import { useSyncExternalStore } from "react";
import "../../../ui/chips/floating-chip/floating-round.css";
import type { PresetEntry } from "../../../settings/preset/active-preset";
import { Face } from "../../../ui/avatar/face";
import { FloatingChip } from "../../../ui/chips/floating-chip/floating-chip";
import { Button } from "../../../ui/controls/button/button";
import { Glyph } from "../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CROSS_PATHS } from "../../../ui/glyph/glyph-markup";
import { type Locale, t } from "../../../ui/i18n";
import type { DrawStore } from "../../../ui/react-root/draw-store";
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

const GRIP_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "currentColor",
  "aria-hidden": "true",
} as const;

const GRIP_PATHS =
  '<circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/>';

interface RecipientChipProps {
  id: Mention;
  name: string;
  /** The character whose face leads the chip; none for everyone. */
  entry?: PresetEntry;
  state?: CastState;
  checked: boolean;
  disabled: boolean;
  tabIndex: number;
}

function RecipientChip({ id, name, entry, state, checked, ...rest }: RecipientChipProps) {
  return (
    <FloatingChip
      {...rest}
      className="yui-uc__chip"
      role="radio"
      data-id={id}
      data-state={state}
      aria-checked={checked}
      title={entry?.name}
      icon={
        entry && (
          <>
            <Face entry={entry} size={20} />
            {state !== "idle" && <span className="yui-uc__chip-dot" aria-hidden="true" />}
          </>
        )
      }
      label={name}
    />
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
          <RecipientChip
            key={entry.id}
            id={entry.id}
            name={entry.name}
            entry={entry}
            state={states[entry.id]!}
            checked={checked === entry.id}
            disabled={!enabled(entry.id)}
            tabIndex={stop === entry.id ? 0 : -1}
          />
        ))}
        <RecipientChip
          id={EVERYONE}
          name={t("unified.everyone")}
          checked={checked === EVERYONE}
          disabled={!enabled(EVERYONE)}
          tabIndex={stop === EVERYONE ? 0 : -1}
        />
      </div>
      {/* Keeps its width however many chips wrap beside it, so the window always has a grab target. */}
      <span className="yui-floating-round yui-uc__grip">
        <Glyph attrs={GRIP_ATTRS} paths={GRIP_PATHS} />
      </span>
      <Button
        className="yui-floating-round yui-uc__close"
        variant="quiet"
        size="sm"
        iconOnly
        aria-label={t("unified.close")}
      >
        <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
      </Button>
    </>
  );
}
