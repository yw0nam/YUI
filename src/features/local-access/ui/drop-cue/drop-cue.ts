/** Passive drag-hover overlay over the character stage while dragging OS files onto the window. */

import "./drop-cue.css";
import { glyph, ICON_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { subscribe as subscribeLocale, t } from "../../../../ui/i18n";

const DROP_ICON_PATHS =
  '<path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M5 17v1a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1"/>';

export interface DropCue {
  show(): void;
  hide(): void;
  dispose(): void;
}

/** Mounts the cue in `host`, which must be a positioned element (it anchors absolutely). */
export function createDropCue(host: HTMLElement): DropCue {
  const el = document.createElement("div");
  el.className = "yui-drop-cue";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = `${glyph(DROP_ICON_PATHS, ICON_ATTRS)}<span class="yui-drop-cue__label"></span>`;
  const label = el.querySelector<HTMLSpanElement>(".yui-drop-cue__label")!;
  const syncLabel = (): void => {
    label.textContent = t("local_access.drop_cue");
  };
  syncLabel();
  const unsubscribeLocale = subscribeLocale(syncLabel);
  host.append(el);

  return {
    show() {
      el.classList.add("is-active");
    },
    hide() {
      el.classList.remove("is-active");
    },
    dispose() {
      unsubscribeLocale();
      el.remove();
    },
  };
}
