/** Passive drag-hover overlay over the character stage while dragging OS files onto the window. */

import "./drop-cue.css";
import { iconMarkup } from "../../../../ui/glyph/icon/icon-markup";
import { subscribe as subscribeLocale, t } from "../../../../ui/i18n";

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
  el.innerHTML = `${iconMarkup("folder")}<span class="yui-drop-cue__label"></span>`;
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
