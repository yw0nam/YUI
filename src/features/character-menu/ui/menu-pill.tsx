/** One row of a Character menu column: a pill, a divider, a status row, or a pick's Sure?/Cancel row. */

import { clsx } from "clsx";
import { Fragment } from "react";
import { Glyph } from "../../../ui/glyph/glyph";
import { Icon } from "../../../ui/glyph/icon/icon";
import { t } from "../../../ui/i18n";
import { CHECK, CHEVRON, GLYPHS, iconOf, type MenuGlyph } from "./glyphs";
import type { MenuItem } from "./items";
import { ChoicesRow, QuestionRow } from "./step-rows";

function PillGlyph({ glyph }: { glyph: MenuGlyph }) {
  if ("icon" in glyph) return <Icon name={glyph.icon} size={24} />;
  return <Glyph {...glyph} />;
}

interface ConfirmRowProps {
  item: MenuItem;
}

function ConfirmRow({ item }: ConfirmRowProps) {
  const glyph = GLYPHS[item.glyph];
  return (
    // biome-ignore lint/a11y/useSemanticElements: the row the menu's CSS lays out like a pill; a fieldset adds its own box
    <div
      className="yui-cmenu__confirm"
      data-id={item.id}
      role="group"
      aria-label={t("character_menu.confirm_label", { label: item.label })}
    >
      <button
        type="button"
        className="yui-cmenu__pill yui-cmenu__sure"
        data-act="sure"
        aria-label={t("character_menu.sure_aria", { label: item.label })}
      >
        {glyph && <PillGlyph glyph={glyph} />}
        <span className="yui-cmenu__label">{t("character_menu.sure")}</span>
      </button>
      <button type="button" className="yui-cmenu__pill yui-cmenu__cancel" data-act="cancel">
        {t("character_menu.cancel")}
      </button>
    </div>
  );
}

interface MenuPillProps {
  item: MenuItem;
  /** `confirm` draws the item's Sure?/Cancel row; `measure` shows every check. */
  variant?: "pill" | "confirm" | "measure";
  /** `resisted` plays the one-shot spring; while she holds Quit, `slot` is its dashed Put it back place and `dim` every other pill. */
  state?: "resisted" | "slot" | "dim";
}

function StatusText({ text }: { text: string }) {
  const parts = text.split(" · ");
  if (parts.length < 2) return text;
  return (
    <span>
      {parts.map((part, idx) => (
        <Fragment key={part}>
          <span className="yui-cmenu__status-part">
            {part}
            {idx < parts.length - 1 ? " ·" : ""}
          </span>
          {idx < parts.length - 1 ? " " : null}
        </Fragment>
      ))}
    </span>
  );
}

export function MenuPill({ item, variant = "pill", state }: MenuPillProps) {
  if (variant === "confirm") return <ConfirmRow item={item} />;
  const icon = iconOf(item.glyph);
  if (item.asks) return <QuestionRow choice={item.asks} />;
  if (item.choices)
    return <ChoicesRow id={item.id} label={item.label} icon={icon} choices={item.choices} />;
  if (item.role === "divider")
    return (
      // biome-ignore lint/a11y/useSemanticElements lint/a11y/useFocusableInteractive lint/a11y/useAriaPropsForRole: a static divider the menu's CSS draws, which the keyboard passes by
      <div className="yui-cmenu__sep" role="separator" />
    );
  if (item.role === "status")
    return (
      // biome-ignore lint/a11y/useFocusableInteractive: a disabled status row the keyboard passes by
      <div className="yui-cmenu__status" role="menuitem" aria-disabled="true">
        {item.value === undefined ? (
          <StatusText text={item.label} />
        ) : (
          <>
            <StatusText text={item.label} />
            <span className="yui-cmenu__substatus">{item.value}</span>
          </>
        )}
      </div>
    );
  const slot = state === "slot";
  const label = slot ? t("character_menu.put_back") : item.label;
  const checkable = item.role === "toggle" || item.role === "choice";
  const glyph = slot ? undefined : (GLYPHS[item.glyph] ?? (icon && { icon }));
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-checked is set only with the menuitemcheckbox and menuitemradio roles
    <button
      type="button"
      className={clsx(
        "yui-cmenu__pill",
        item.on === true && "is-on",
        item.role === "back" && "is-back",
        item.role === "danger" && !slot && "is-danger",
        item.tone && `is-${item.tone}`,
        state && `is-${state}`,
      )}
      data-id={item.id}
      role={
        item.role === "toggle"
          ? "menuitemcheckbox"
          : item.role === "choice"
            ? "menuitemradio"
            : "menuitem"
      }
      aria-checked={checkable ? (item.on === "mixed" ? "mixed" : item.on === true) : undefined}
      aria-disabled={item.disabled || undefined}
      aria-haspopup={item.role === "list" ? "menu" : undefined}
      aria-label={slot ? label : item.aria}
      title={
        item.role === "toggle" ? undefined : (item.value ?? (item.named ? item.label : undefined))
      }
      inert={state === "dim"}
    >
      {glyph && <PillGlyph glyph={glyph} />}
      <span className="yui-cmenu__text">
        <span className={clsx("yui-cmenu__label", item.named && "is-named")}>{label}</span>
        {item.value !== undefined && <span className="yui-cmenu__value">{item.value}</span>}
      </span>
      {item.dot && <span className="yui-cmenu__dot" aria-hidden="true" />}
      {(item.role === "list" || item.tone === "trouble") && <Glyph {...CHEVRON} />}
      {item.role === "choice" && (item.on === true || variant === "measure") && (
        <Glyph {...CHECK} />
      )}
    </button>
  );
}
