/** One row of a Character menu column: a pill, a divider, a status row, the goal field, or a pick's Sure?/Cancel row. */

import { clsx } from "clsx";
import { Glyph } from "../../../ui/glyph/glyph";
import { Icon } from "../../../ui/glyph/icon/icon";
import { t } from "../../../ui/i18n";
import { CHECK, CHEVRON, GLYPHS, type MenuGlyph } from "./glyphs";
import { GoalField } from "./goal-field";
import type { MenuItem } from "./items";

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
  /** `confirm` draws the item's Sure?/Cancel row; `measure` shows every check and On text. */
  variant?: "pill" | "confirm" | "measure";
  /** Draws the one-shot resistance spring. */
  resisted?: boolean;
  /** Draws Quit's dashed Put it back slot while she holds the pill. */
  slot?: boolean;
  /** Dims and makes inactive while she holds Quit. */
  dim?: boolean;
}

export function MenuPill({
  item,
  variant = "pill",
  resisted = false,
  slot = false,
  dim = false,
}: MenuPillProps) {
  if (variant === "confirm") return <ConfirmRow item={item} />;
  if (item.role === "divider")
    return (
      // biome-ignore lint/a11y/useSemanticElements lint/a11y/useFocusableInteractive lint/a11y/useAriaPropsForRole: a static divider the menu's CSS draws, which the keyboard passes by
      <div className="yui-cmenu__sep" role="separator" />
    );
  if (item.role === "status")
    return (
      // biome-ignore lint/a11y/useFocusableInteractive: a disabled status row the keyboard passes by
      <div className="yui-cmenu__status" role="menuitem" aria-disabled="true">
        {item.goal !== undefined && <span className="yui-cmenu__goal">{item.goal}</span>}
        <span className="yui-cmenu__status-text">
          {item.goal === undefined ? item.label : ` · ${item.label}`}
        </span>
      </div>
    );
  if (item.role === "field") return <GoalField item={item} />;
  const measuring = variant === "measure";
  const checkable = item.role === "toggle" || item.role === "choice";
  // Talk's ON state is the open input itself; every other ON toggle names it in text.
  const onText =
    item.role === "toggle" ? item.id !== "talk" && (item.on || measuring) : item.onText === true;
  const glyph = GLYPHS[item.glyph];
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-checked is set only with the menuitemcheckbox and menuitemradio roles
    <button
      type="button"
      className={clsx(
        "yui-cmenu__pill",
        slot && "is-slot",
        !slot && (item.role === "toggle" || item.role === "list") && item.on === true && "is-on",
        !slot && item.role === "back" && "is-back",
        !slot && item.role === "danger" && "is-danger",
        !slot && resisted && "is-resisted",
        dim && "is-dim",
      )}
      data-id={item.id}
      role={
        item.role === "toggle"
          ? "menuitemcheckbox"
          : item.role === "choice"
            ? "menuitemradio"
            : "menuitem"
      }
      aria-checked={checkable ? item.on === true : undefined}
      aria-haspopup={item.role === "list" ? "menu" : undefined}
      aria-label={slot ? t("character_menu.put_back") : item.aria || undefined}
      inert={dim}
    >
      {!slot && glyph && <PillGlyph glyph={glyph} />}
      <span className="yui-cmenu__label">{slot ? t("character_menu.put_back") : item.label}</span>
      {!slot && item.role === "list" && <Glyph {...CHEVRON} />}
      {!slot && item.role === "choice" && (item.on || measuring) && <Glyph {...CHECK} />}
      {!slot && item.badge !== undefined && <span className="yui-cmenu__badge">{item.badge}</span>}
      {!slot && onText && <span className="yui-cmenu__on">{t("character_menu.on")}</span>}
    </button>
  );
}
