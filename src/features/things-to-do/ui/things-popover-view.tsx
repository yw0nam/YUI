/** React view for the Things to do popover: list, Focus length, and Focus goal steps. */

import clsx from "clsx";
import { type FocusEvent, type KeyboardEvent, useSyncExternalStore } from "react";
import type { ThingsAvailability } from "../../../io/bridge/message/things";
import type { FocusChoice } from "../../../settings/rest/rest-choices";
import { FOCUS_MIN } from "../../../settings/rest/rest-end";
import { GOAL_MAX_CHARS } from "../../../settings/rest/rest-settings";
import { Glyph } from "../../../ui/glyph/glyph";
import { ICON_ATTRS } from "../../../ui/glyph/glyph-markup";
import { type Locale, t } from "../../../ui/i18n";
import { isImeComposing } from "../../../ui/ime/is-ime-composing";
import type { DrawStore } from "../../../ui/react-root/draw-store";
import { THINGS_GLYPHS } from "./glyphs";
import {
  availabilityBannerKey,
  FOCUS_LENGTHS,
  itemRowState,
  THINGS_ITEMS,
  type ThingsItem,
} from "./items";

export type ThingsPopoverStep =
  | { kind: "list" }
  | { kind: "length" }
  | { kind: "goal"; choice: FocusChoice };

export interface ThingsPopoverDraw {
  locale: Locale;
  open: boolean;
  instant: boolean;
  availability: ThingsAvailability;
  step: ThingsPopoverStep;
  goal: string;
  activeTarget: string;
}

interface ThingsPopoverViewProps {
  id: string;
  store: DrawStore<ThingsPopoverDraw>;
  onSelectItem(item: ThingsItem, animate: boolean): void;
  onConnect(animate: boolean): void;
  onSelectLength(choice: FocusChoice): void;
  onBack(): void;
  onGoalChange(value: string): void;
  onStartFocus(choice: FocusChoice, animate: boolean): void;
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
  onGoalChange,
  onStartFocus,
  onActiveTargetChange,
  onFocusLeave,
  onPointerDownInside,
}: ThingsPopoverViewProps) {
  const { open, instant, availability, step, goal, activeTarget } = useSyncExternalStore(
    store.subscribe,
    store.get,
  );
  const captionId = `${id}-caption`;
  const banner = step.kind === "list" ? availabilityBannerKey(availability) : null;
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
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const row = rows[currentIndex];
      if (!row || row.getAttribute("aria-disabled") === "true") return;
      const target = row.dataset.focusTarget;
      if (step.kind === "list") {
        const item = THINGS_ITEMS.find((entry) => entry.id === target);
        if (item) onSelectItem(item, false);
      } else if (step.kind === "length") {
        if (target === "back") onBack();
        else if (target === "focus_25" || target === "focus_50") onSelectLength(target);
      }
      return;
    } else {
      return;
    }
    e.preventDefault();
    const next = rows[nextIndex];
    if (!next) return;
    if (next.dataset.focusTarget) onActiveTargetChange(next.dataset.focusTarget);
    next.focus({ preventScroll: true });
  }

  function handleGoalKeyDown(e: KeyboardEvent<HTMLInputElement>, choice: FocusChoice): void {
    if (isImeComposing(e.nativeEvent)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      onStartFocus(choice, false);
    }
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
      {banner && (
        <div className="yui-things-pop__banner">
          <span>{t(banner)}</span>
          <button
            type="button"
            className="yui-things-pop__connect"
            onClick={(e) => onConnect(e.detail > 0)}
          >
            {t("things.connect_agent")}
          </button>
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
            const { disabled, subKey } = itemRowState(item, availability);
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className="yui-things-pop__row"
                aria-disabled={disabled || undefined}
                tabIndex={activeTarget === item.id ? 0 : -1}
                data-focus-target={item.id}
                onFocus={() => onActiveTargetChange(item.id)}
                onClick={(e) => {
                  if (!disabled) onSelectItem(item, e.detail > 0);
                }}
              >
                <Glyph attrs={ICON_ATTRS} paths={THINGS_GLYPHS[item.glyph]} />
                <span className="yui-things-pop__row-body">
                  <span className="yui-things-pop__row-title">{t(item.titleKey)}</span>
                  <span className="yui-things-pop__row-sub">{t(subKey)}</span>
                </span>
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
            className="yui-things-pop__row yui-things-pop__row--compact"
            tabIndex={activeTarget === "back" ? 0 : -1}
            data-focus-target="back"
            onFocus={() => onActiveTargetChange("back")}
            onClick={onBack}
          >
            <Glyph attrs={ICON_ATTRS} paths={THINGS_GLYPHS.back} />
            <span className="yui-things-pop__row-title">{t("character_menu.back")}</span>
          </button>
          {FOCUS_LENGTHS.map(({ choice, labelKey }) => (
            <button
              key={choice}
              type="button"
              role="menuitem"
              className="yui-things-pop__row yui-things-pop__row--compact"
              tabIndex={activeTarget === choice ? 0 : -1}
              data-focus-target={choice}
              onFocus={() => onActiveTargetChange(choice)}
              onClick={() => onSelectLength(choice)}
            >
              <Glyph attrs={ICON_ATTRS} paths={THINGS_GLYPHS.focus} />
              <span className="yui-things-pop__row-title">{t(labelKey)}</span>
            </button>
          ))}
        </div>
      )}
      {step.kind === "goal" && (
        // biome-ignore lint/a11y/useSemanticElements: a labelled popover step group, not a form fieldset
        <div className="yui-things-pop__goal" role="group" aria-labelledby={captionId}>
          <button
            type="button"
            className="yui-things-pop__row yui-things-pop__row--compact"
            onClick={onBack}
          >
            <Glyph attrs={ICON_ATTRS} paths={THINGS_GLYPHS.back} />
            <span className="yui-things-pop__row-title">{t("character_menu.back")}</span>
          </button>
          <input
            type="text"
            className="yui-things-pop__goal-input"
            maxLength={GOAL_MAX_CHARS}
            placeholder={t("character_menu.focus_goal")}
            aria-label={t("character_menu.focus_goal")}
            autoComplete="off"
            value={goal}
            onChange={(e) => onGoalChange(e.currentTarget.value)}
            onKeyDown={(e) => handleGoalKeyDown(e, step.choice)}
          />
          <button
            type="button"
            className="yui-things-pop__start"
            onClick={(e) => onStartFocus(step.choice, e.detail > 0)}
          >
            {t("character_menu.focus_start", { n: FOCUS_MIN[step.choice] })}
          </button>
        </div>
      )}
    </div>
  );
}
