/** The owner line and the state word a terminal's row, rail item and pane head lead with. */

import "./terminal-meta.css";
import type { AccessRequest, Terminal } from "../../../../contract";
import type { PresetEntry } from "../../../../settings/preset/active-preset";
import { avatarEl } from "../../../../ui/avatar/avatar";
import { glyph, PLUS_PATHS } from "../../../../ui/glyph/glyph-markup";
import { iconMarkup } from "../../../../ui/glyph/icon/icon-markup";
import { t } from "../../../../ui/i18n";

/** A preset's stored entry, or one named by its id. */
export type PresetLookup = (id: string) => PresetEntry;

export const PLUS_SVG = glyph(PLUS_PATHS);

export interface StateWord {
  text: string;
  tone: "" | "is-input-required" | "is-exited";
}

/** The terminal icon for the user's terminal, the opening preset's face otherwise. */
export function ownerMark(terminal: Terminal, preset: PresetLookup, sizePx: number): HTMLElement {
  if (terminal.owner.kind === "preset") return avatarEl(preset(terminal.owner.presetId), sizePx);
  const el = document.createElement("span");
  el.className = "yui-terminal-glyph";
  el.innerHTML = iconMarkup("term", 20);
  return el;
}

export function ownerLine(terminal: Terminal, preset: PresetLookup): HTMLElement {
  const el = document.createElement("span");
  el.className = "yui-threads-source";
  const mark = document.createElement("span");
  mark.className = "yui-threads-source__mark";
  mark.setAttribute("aria-hidden", "true");
  mark.append(ownerMark(terminal, preset, 20));
  const { owner } = terminal;
  el.append(mark, owner.kind === "user" ? t("terminal.owner_user") : preset(owner.presetId).name);
  return el;
}

/** A row's state: a waiting request first, then an exit, then who holds access; null for a running shell. */
export function rowState(
  terminal: Terminal,
  requests: AccessRequest[],
  preset: PresetLookup,
): StateWord | null {
  if (requests.some((r) => r.terminalId === terminal.id))
    return { text: t("terminal.state_asks"), tone: "is-input-required" };
  if (terminal.exitCode !== null) return { text: t("terminal.state_exited"), tone: "is-exited" };
  if (terminal.access)
    return { text: t("terminal.state_access", { name: preset(terminal.access).name }), tone: "" };
  return null;
}

/** The pane head's state: the shell's own exit, since the card and the access line speak for the rest. */
export function paneState(terminal: Terminal): StateWord | null {
  return terminal.exitCode === null
    ? null
    : { text: t("terminal.state_exited"), tone: "is-exited" };
}

/** The state's element, or none for a state that goes unsaid. */
export function stateWord(state: StateWord | null): HTMLElement[] {
  if (!state) return [];
  const el = document.createElement("span");
  el.className = `yui-threads-state ${state.tone}`.trim();
  el.textContent = state.text;
  return [el];
}
