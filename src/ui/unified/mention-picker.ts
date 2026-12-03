/**
 * The @ list over the unified chat window's field — a combobox listbox after the model combobox:
 * it opens on an `@` fragment before the caret, filters the open presets by name and offers
 * @everyone. Enter and Tab pick the highlighted option; a pick removes the fragment and reports
 * the choice.
 */

import { createElement } from "react";
import { displayName } from "../../io/chat/card/resolve-card";
import type { PresetEntry } from "../../settings/preset/active-preset";
import { t } from "../i18n";
import { createListbox } from "../listbox/listbox";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type MentionListDraw, MentionListView, type MentionOption } from "./mention-list-view";
import { EVERYONE, type Mention } from "./targets";

const LIST_ID = "yui-uc-mention-list";
/** Matches the `@fragment` that ends the text before the caret. */
const FRAGMENT = /(^|\s)@([^\s@]*)$/;

export interface MentionPicker {
  /** Rebuilds the open list from the current cast, keeping the highlight; a closed list stays closed. */
  refresh(): void;
  dispose(): void;
}

export function createMentionPicker(deps: {
  field: HTMLTextAreaElement;
  /** Where the list sits; a positioned ancestor of the field. */
  mount: HTMLElement;
  cast: () => PresetEntry[];
  /** The recipients the list offers. */
  allowed: (mention: Mention) => boolean;
  onPick: (mention: Mention) => void;
}): MentionPicker {
  const { field, mount, onPick } = deps;

  const list = document.createElement("div");
  list.className = "yui-uc__pop";
  list.id = LIST_ID;
  list.hidden = true;
  const draw = createDrawStore<MentionListDraw>({ options: [] });
  const view = mountReactRoot(list, createElement(MentionListView, { id: LIST_ID, store: draw }), {
    name: "mention-list",
  });
  mount.prepend(list);

  let options: Array<{ id: string; el: HTMLElement }> = [];
  const box = createListbox({ field, root: list, onPick: pick });
  const { close, activate, isOpen } = box;
  let fragment = "";

  const fragmentBeforeCaret = (): RegExpExecArray | null =>
    FRAGMENT.exec(field.value.slice(0, field.selectionStart ?? field.value.length));

  function open(next: string): void {
    fragment = next;
    const prefix = fragment.toLowerCase();
    const labelOf = (e: PresetEntry): string => displayName(null, e, t("character.unnamed"));
    const matches = deps
      .cast()
      .filter((e) => deps.allowed(e.id) && labelOf(e).toLowerCase().startsWith(prefix));
    const shown: MentionOption[] = matches.map((e) => ({ id: e.id, label: labelOf(e), entry: e }));
    if (deps.allowed(EVERYONE))
      shown.push({ id: EVERYONE, label: `@${EVERYONE}`, sub: t("unified.everyone_sub") });
    draw.set({ options: shown });
    options = [...list.querySelectorAll<HTMLElement>(".yui-uc__opt")].map((el, i) => ({
      id: shown[i]!.id,
      el,
    }));
    if (options.length === 0) {
      close();
      return;
    }
    box.set(options);
    box.open();
    if (matches.length > 0) activate(0);
  }

  function pick(id: string): void {
    const m = fragmentBeforeCaret();
    if (m) {
      const caret = field.selectionStart ?? field.value.length;
      const start = caret - m[2]!.length - 1;
      field.value = field.value.slice(0, start) + field.value.slice(caret);
      field.setSelectionRange(start, start);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    close();
    onPick(id);
  }

  function onCaret(): void {
    const m = fragmentBeforeCaret();
    if (m) open(m[2]!);
    else close();
  }

  function onListMousedown(e: MouseEvent): void {
    // Lands before the field's blur — focus stays on the field.
    e.preventDefault();
    box.pickTarget(e.target);
  }

  field.addEventListener("input", onCaret);
  field.addEventListener("click", onCaret);
  list.addEventListener("mousedown", onListMousedown);

  return {
    refresh() {
      if (!isOpen()) return;
      const keep = box.active();
      open(fragment);
      if (keep !== -1 && options.length > 0) activate(keep);
    },
    dispose() {
      box.dispose();
      field.removeEventListener("input", onCaret);
      field.removeEventListener("click", onCaret);
      view.unmount();
      list.remove();
    },
  };
}
