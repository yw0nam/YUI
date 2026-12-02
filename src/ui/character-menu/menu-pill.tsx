/** One row of a Character menu column: a pill, a divider, a status row, or a pick's Sure?/Cancel row. */

import { clsx } from "clsx";
import { t } from "../i18n";
import { CHECK, CHEVRON, GLYPHS, type MenuGlyph } from "./glyphs";
import type { MenuItem } from "./items";

interface SvgProps {
  glyph: MenuGlyph;
}

function Svg({ glyph }: SvgProps) {
  return (
    <svg
      {...glyph.attrs}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: the paths are constants of this folder.
      dangerouslySetInnerHTML={{ __html: glyph.paths }}
    />
  );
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
        {glyph && <Svg glyph={glyph} />}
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
}

export function MenuPill({ item, variant = "pill" }: MenuPillProps) {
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
        {item.label}
      </div>
    );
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
        (item.role === "toggle" || item.role === "list") && item.on === true && "is-on",
        item.role === "back" && "is-back",
        item.role === "danger" && "is-danger",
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
      aria-label={item.aria || undefined}
    >
      {glyph && <Svg glyph={glyph} />}
      <span className="yui-cmenu__label">{item.label}</span>
      {item.role === "list" && <Svg glyph={CHEVRON} />}
      {item.role === "choice" && (item.on || measuring) && <Svg glyph={CHECK} />}
      {item.badge !== undefined && <span className="yui-cmenu__badge">{item.badge}</span>}
      {onText && <span className="yui-cmenu__on">{t("character_menu.on")}</span>}
    </button>
  );
}
