/** Things to do popover anchored to the text input's leading button. */

import "./things-popover.css";
import { createElement } from "react";
import type { ThingsAvailability, ThingsPick } from "../../../io/bridge/message/things";
import type { FocusChoice } from "../../../settings/rest/rest-choices";
import { getLocale, subscribe as subscribeLocale, t } from "../../../ui/i18n";
import { isImeComposing } from "../../../ui/ime/is-ime-composing";
import { createDrawStore } from "../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../ui/react-root/mount-react-root";
import type { PopoverHost } from "../../../ui/surfaces/popover-host";
import type { ThingsItem } from "./items";
import { type ThingsPopoverDraw, ThingsPopoverView } from "./things-popover-view";

export interface ThingsPopoverDeps {
  host: PopoverHost;
  onPick(pick: ThingsPick): void;
  /** Calls `onBlur` each time the window loses focus; resolves to the unlisten. */
  onWindowBlur(onBlur: () => void): Promise<() => void>;
}

export interface ThingsPopover {
  open(): void;
  setAvailability(value: ThingsAvailability): void;
  dispose(): void;
}

export function createThingsPopover({
  host,
  onPick,
  onWindowBlur,
}: ThingsPopoverDeps): ThingsPopover {
  const id = `yui-things-pop-${crypto.randomUUID()}`;
  const mount = document.createElement("div");
  mount.className = "yui-things-pop-host";

  const draw = createDrawStore<ThingsPopoverDraw>({
    locale: getLocale(),
    open: false,
    instant: true,
    availability: "none",
    step: { kind: "list" },
    goal: "",
    activeTarget: "focus",
  });

  let isOpen = false;
  let disposed = false;
  let swapping = false;
  let pointerDownOnButton = false;
  let pointerDownInside = false;
  let offWindowBlur: (() => void) | null = null;

  function focusSelector(selector: string): void {
    const target = mount.querySelector<HTMLElement>(selector);
    target?.focus({ preventScroll: true });
  }

  function swapStep(run: () => void): void {
    swapping = true;
    try {
      run();
    } finally {
      swapping = false;
    }
  }

  function onDocumentKeyDown(e: KeyboardEvent): void {
    if (!isOpen || e.key !== "Escape") return;
    if (isImeComposing(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closePopover(false);
    host.button.focus({ preventScroll: true });
  }

  function onDocumentPointerDown(e: PointerEvent): void {
    if (!isOpen) return;
    const target = e.target;
    if (target instanceof Node && (mount.contains(target) || host.button.contains(target))) return;
    closePopover(true);
  }

  function clearPointerFlags(): void {
    pointerDownOnButton = false;
    pointerDownInside = false;
  }

  function openPopover(animate: boolean): void {
    if (host.isBusy()) return;
    host.closeCommandList();
    const wasOpen = isOpen;
    if (!wasOpen) {
      document.addEventListener("keydown", onDocumentKeyDown, true);
      document.addEventListener("pointerdown", onDocumentPointerDown);
    }
    isOpen = true;
    host.button.setAttribute("aria-expanded", "true");
    swapStep(() => {
      draw.set({
        open: true,
        instant: !animate,
        step: { kind: "list" },
        goal: "",
        activeTarget: "focus",
      });
      if (!wasOpen) host.setOpen(true);
      focusSelector('[data-focus-target="focus"]');
    });
  }

  function closePopover(animate: boolean): void {
    if (!isOpen) return;
    isOpen = false;
    document.removeEventListener("keydown", onDocumentKeyDown, true);
    document.removeEventListener("pointerdown", onDocumentPointerDown);
    host.button.setAttribute("aria-expanded", "false");
    draw.set({ open: false, instant: !animate });
    host.setOpen(false);
  }

  function handleSelectItem(item: ThingsItem, animate: boolean): void {
    if (item.kind === "focus") {
      swapStep(() => {
        draw.set({ step: { kind: "length" }, activeTarget: "focus_25" });
        focusSelector('[data-focus-target="focus_25"]');
      });
      return;
    }
    closePopover(animate);
    onPick({ kind: "request", text: t(item.requestKey) });
    host.focusField();
  }

  function handleConnect(animate: boolean): void {
    closePopover(animate);
    onPick({ kind: "connect" });
  }

  function handleSelectLength(choice: FocusChoice): void {
    swapStep(() => {
      draw.set({ step: { kind: "goal", choice }, goal: "" });
      focusSelector(".yui-things-pop__goal-input");
    });
  }

  function handleBack(): void {
    const { step } = draw.get();
    if (step.kind === "length") {
      swapStep(() => {
        draw.set({ step: { kind: "list" }, activeTarget: "focus" });
        focusSelector('[data-focus-target="focus"]');
      });
      return;
    }
    if (step.kind === "goal") {
      const { choice } = step;
      swapStep(() => {
        draw.set({ step: { kind: "length" }, activeTarget: choice });
        focusSelector(`[data-focus-target="${choice}"]`);
      });
    }
  }

  function handleStartFocus(choice: FocusChoice, animate: boolean): void {
    const trimmed = draw.get().goal.trim();
    closePopover(animate);
    onPick(trimmed ? { kind: "focus", choice, goal: trimmed } : { kind: "focus", choice });
    host.focusField();
  }

  function handleFocusLeave(relatedTarget: EventTarget | null): void {
    if (!isOpen || swapping || pointerDownInside) return;
    if (pointerDownOnButton && relatedTarget === host.button) return;
    closePopover(false);
  }

  const view = mountReactRoot(
    mount,
    createElement(ThingsPopoverView, {
      id,
      store: draw,
      onSelectItem: handleSelectItem,
      onConnect: handleConnect,
      onSelectLength: handleSelectLength,
      onBack: handleBack,
      onGoalChange(goal) {
        draw.set({ goal });
      },
      onStartFocus: handleStartFocus,
      onActiveTargetChange(activeTarget) {
        if (draw.get().activeTarget !== activeTarget) draw.set({ activeTarget });
      },
      onFocusLeave: handleFocusLeave,
      onPointerDownInside() {
        pointerDownInside = true;
      },
    }),
    { name: "things-popover" },
  );
  host.form.prepend(mount);

  host.button.setAttribute("aria-haspopup", "menu");
  host.button.setAttribute("aria-expanded", "false");
  host.button.setAttribute("aria-controls", id);

  function onButtonPointerDown(): void {
    pointerDownOnButton = true;
  }

  function onButtonClick(e: MouseEvent): void {
    pointerDownOnButton = false;
    const animate = e.detail > 0;
    if (isOpen) closePopover(animate);
    else openPopover(animate);
  }

  host.button.addEventListener("pointerdown", onButtonPointerDown);
  host.button.addEventListener("click", onButtonClick);
  window.addEventListener("pointerup", clearPointerFlags);
  window.addEventListener("pointercancel", clearPointerFlags);

  const offBusy = host.onBusyChange((busy) => {
    if (busy) closePopover(false);
  });
  const offCommandList = host.onCommandListOpen(() => closePopover(false));
  const offInputClose = host.onInputClose(() => closePopover(false));
  const offLocale = subscribeLocale((locale) => {
    draw.set({ locale });
  });
  void onWindowBlur(() => closePopover(false)).then((unlisten) => {
    if (disposed) unlisten();
    else offWindowBlur = unlisten;
  });

  return {
    open() {
      openPopover(false);
    },
    setAvailability(availability) {
      draw.set({ availability });
    },
    dispose() {
      disposed = true;
      if (isOpen) closePopover(false);
      offWindowBlur?.();
      offWindowBlur = null;
      offBusy();
      offCommandList();
      offInputClose();
      offLocale();
      host.button.removeEventListener("pointerdown", onButtonPointerDown);
      host.button.removeEventListener("click", onButtonClick);
      window.removeEventListener("pointerup", clearPointerFlags);
      window.removeEventListener("pointercancel", clearPointerFlags);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      document.removeEventListener("pointerdown", onDocumentPointerDown);
      view.unmount();
      mount.remove();
    },
  };
}
