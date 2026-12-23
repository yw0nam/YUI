/** React view for the Things to do popover: list and Focus length steps. */

import clsx from "clsx";
import { type FocusEvent, type KeyboardEvent, useSyncExternalStore } from "react";
import type { ThingsAvailability } from "../../../io/bridge/message/things";
import type { FocusChoice } from "../../../settings/rest/rest-choices";
import { Button } from "../../../ui/controls/button/button";
import { Glyph } from "../../../ui/glyph/glyph";
import { CHEVRON_LEFT_PATHS, CHEVRON_PATHS, ICON_ATTRS } from "../../../ui/glyph/glyph-markup";
import { Icon } from "../../../ui/glyph/icon/icon";
import { type Locale, t } from "../../../ui/i18n";
import type { DrawStore } from "../../../ui/react-root/draw-store";
import { THINGS_GLYPHS } from "./glyphs";
import {
  availabilityBannerKey,
  FOCUS_LENGTHS,
  itemRowState,
  THINGS_ITEMS,
  type ThingsItem,
} from "./items";

export type ThingsPopoverStep = { kind: "list" } | { kind: "length" };

export interface ThingsPopoverDraw {
  locale: Locale;
  open: boolean;
  instant: boolean;
  availability: ThingsAvailability;
  step: ThingsPopoverStep;
  activeTarget: string;
}

interface ThingsPopoverViewProps {
  id: string;
  store: DrawStore<ThingsPopoverDraw>;
  onSelectItem(item: ThingsItem, animate: boolean): void;
  onConnect(animate: boolean): void;
  onSelectLength(choice: FocusChoice, animate: boolean): void;
  onBack(): void;
  onActiveTargetChange(target: string): void;
  onFocusLeave(relatedTarget: EventTarget | null): void;
  onPointerDownInside(): void;
}

export function ThingsPopoverView({
  id,
  store,
  onSelectItem,
  onConnect,
  onSelectLength,
  onBack,
  onActiveTargetChange,
  onFocusLeave,
  onPointerDownInside,
}: ThingsPopoverViewProps) {
  const { open, instant, availability, step, activeTarget } = useSyncExternalStore(
    store.subscribe,
    store.get,
  );
  const captionId = `${id}-caption`;
  const state = availabilityBannerKey(availability);
  const caption = step.kind === "list" ? t("things.name") : t("things.focus_title");

  function handleMenuKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    if (rows.length === 0) return;
    const active = document.activeElement;
    const currentIndex = active instanceof HTMLElement ? rows.indexOf(active) : -1;
    let nextIndex = -1;
    if (e.key === "ArrowDown") {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % rows.length;
    } else if (e.key === "ArrowUp") {
      nextIndex =
        currentIndex < 0 ? rows.length - 1 : (currentIndex - 1 + rows.length) % rows.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = rows.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    const next = rows[nextIndex];
    if (!next) return;
    if (next.dataset.focusTarget) onActiveTargetChange(next.dataset.focusTarget);
    next.focus({ preventScroll: true });
  }

  function handleBlur(e: FocusEvent<HTMLDivElement>): void {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    onFocusLeave(next);
  }

  return (
    <div
      id={id}
      className={clsx("yui-things-pop", open && "is-open", instant && "is-instant")}
      aria-hidden={open ? undefined : true}
      onBlur={handleBlur}
      onPointerDown={onPointerDownInside}
    >
      <div id={captionId} className="yui-things-pop__caption">
        {caption}
      </div>
      {step.kind === "list" && availability !== "agent" && (
        <div className="yui-things-pop__banner">
          {state && <span>{t(state)}</span>}
          <Button variant="primary" size="sm" onClick={(e) => onConnect(e.detail > 0)}>
            {t("things.connect_agent")}
          </Button>
        </div>
      )}
      {step.kind === "list" && (
        <div
          className="yui-things-pop__rows"
          role="menu"
          aria-labelledby={captionId}
          onKeyDown={handleMenuKeyDown}
        >
          {THINGS_ITEMS.map((item) => {
            const { disabled, tipKey } = itemRowState(item, availability);
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className="yui-things-pop__row"
                aria-disabled={disabled || undefined}
                title={tipKey && t(tipKey)}
                tabIndex={activeTarget === item.id ? 0 : -1}
                data-focus-target={item.id}
                onFocus={() => onActiveTargetChange(item.id)}
                onClick={(e) => {
                  if (!disabled) onSelectItem(item, e.detail > 0);
                }}
              >
                <Icon name={THINGS_GLYPHS[item.glyph]} size={24} />
                <span className="yui-things-pop__row-title">{t(item.titleKey)}</span>
                {item.kind === "focus" && <Glyph attrs={ICON_ATTRS} paths={CHEVRON_PATHS} />}
              </button>
            );
          })}
        </div>
      )}
      {step.kind === "length" && (
        <div
          className="yui-things-pop__rows"
          role="menu"
          aria-labelledby={captionId}
          onKeyDown={handleMenuKeyDown}
        >
          <button
            type="button"
            role="menuitem"
            className="yui-things-pop__row"
            tabIndex={activeTarget === "back" ? 0 : -1}
            data-focus-target="back"
            onFocus={() => onActiveTargetChange("back")}
            onClick={onBack}
          >
            <Glyph attrs={ICON_ATTRS} paths={CHEVRON_LEFT_PATHS} />
            <span className="yui-things-pop__row-title">{t("character_menu.back")}</span>
          </button>
          {FOCUS_LENGTHS.map(({ choice, labelKey }) => (
            <button
              key={choice}
              type="button"
              role="menuitem"
              className="yui-things-pop__row"
              tabIndex={activeTarget === choice ? 0 : -1}
              data-focus-target={choice}
              onFocus={() => onActiveTargetChange(choice)}
              onClick={(e) => onSelectLength(choice, e.detail > 0)}
            >
              <Icon name={THINGS_GLYPHS.focus} size={24} />
              <span className="yui-things-pop__row-title">{t(labelKey)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
