/** What the shown page asks for: it names the head's icon and tint. */

import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import type { IconName } from "../../../../ui/glyph/icon/icon-art";

export type AskKind = "ask" | "settings" | "plugin" | "folder" | "exec" | "warn";

export const KIND_ICON: Record<AskKind, IconName> = {
  ask: "ask",
  settings: "gear",
  plugin: "plugin",
  folder: "folder",
  exec: "term",
  warn: "warn",
};

/** `warned`: the command card shows its allow-all warning. */
export function askKind(frame: AskWindowFrame, warned: boolean): AskKind {
  if (frame.type === "ask") return "ask";
  if (frame.type === "settings_request") return "settings";
  if (frame.type === "plugin_request") return "plugin";
  if (frame.kind !== "exec") return "folder";
  return warned && frame.phase === undefined ? "warn" : "exec";
}
