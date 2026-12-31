/** Reads a shortcut accelerator from a key event. */

import type { Os } from "../../../tauri-env";

export type AcceleratorFromEventResult =
  | { kind: "accelerator"; accelerator: string }
  | { kind: "pending" }
  | { kind: "refused"; reason: "keys" | "reserved" | "win_key" | "f12" };

type KeyEvent = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ShiftLeft",
  "ShiftRight",
  "MetaLeft",
  "MetaRight",
]);

const RESERVED_WINDOWS: ReadonlySet<string> = new Set([
  "Ctrl+A",
  "Ctrl+C",
  "Ctrl+V",
  "Ctrl+X",
  "Ctrl+Z",
  "Alt+F4",
  "Alt+Space",
]);

const RESERVED: Record<Os, ReadonlySet<string>> = {
  macos: new Set([
    "Super+A",
    "Super+C",
    "Super+V",
    "Super+X",
    "Super+Z",
    "Super+Q",
    "Super+W",
    "Super+Space",
    "Ctrl+Space",
    "Ctrl+Alt+Space",
    "Alt+Super+Space",
  ]),
  windows: RESERVED_WINDOWS,
  other: RESERVED_WINDOWS,
};

function parseKey(code: string): { key: string; isFn: boolean } | null {
  if (code === "Space") return { key: "Space", isFn: false };
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return { key: letter[1], isFn: false };
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return { key: digit[1], isFn: false };
  if (/^F(?:[1-9]|1[0-9]|20)$/.test(code)) return { key: code, isFn: true };
  return null;
}

export function acceleratorFromEvent(event: KeyEvent, os: Os): AcceleratorFromEventResult {
  if (os === "windows" && event.metaKey) return { kind: "refused", reason: "win_key" };
  if (MODIFIER_CODES.has(event.code)) return { kind: "pending" };
  const key = parseKey(event.code);
  if (!key) return { kind: "refused", reason: "keys" };
  if (os === "windows" && key.key === "F12") return { kind: "refused", reason: "f12" };
  if (!key.isFn && !event.ctrlKey && !event.altKey && !event.metaKey) {
    return { kind: "refused", reason: "keys" };
  }
  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push("Ctrl");
  if (event.altKey) modifiers.push("Alt");
  if (event.shiftKey) modifiers.push("Shift");
  if (event.metaKey) modifiers.push("Super");
  const accelerator = [...modifiers, key.key].join("+");
  if (RESERVED[os].has(accelerator)) return { kind: "refused", reason: "reserved" };
  return { kind: "accelerator", accelerator };
}
