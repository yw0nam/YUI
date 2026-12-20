/** accelerator-from-event.test.ts — the shortcut recorder's key-event rules. */

import { describe, expect, it } from "vitest";
import type { Os } from "../../../tauri-env";
import { acceleratorFromEvent } from "./accelerator-from-event";

type KeyEvent = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

type Result =
  | { kind: "accelerator"; accelerator: string }
  | { kind: "pending" }
  | { kind: "refused"; reason: "keys" | "reserved" | "win_key" | "f12" };

function ev(
  code: string,
  mods: Partial<Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey">> = {},
): KeyEvent {
  return { code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods };
}

const cases: [string, Os, KeyEvent, Result][] = [
  [
    "macOS: Ctrl+Alt+K",
    "macos",
    ev("KeyK", { ctrlKey: true, altKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+Alt+K" },
  ],
  [
    "macOS: all modifiers in canonical order",
    "macos",
    ev("KeyK", { ctrlKey: true, altKey: true, shiftKey: true, metaKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+Alt+Shift+Super+K" },
  ],
  [
    "macOS: Command+Shift+C is not reserved",
    "macos",
    ev("KeyC", { metaKey: true, shiftKey: true }),
    { kind: "accelerator", accelerator: "Shift+Super+C" },
  ],
  [
    "macOS: Ctrl+Shift+C is not reserved",
    "macos",
    ev("KeyC", { ctrlKey: true, shiftKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+Shift+C" },
  ],
  [
    "macOS: digit with Ctrl",
    "macos",
    ev("Digit0", { ctrlKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+0" },
  ],
  ["macOS: F1 alone", "macos", ev("F1"), { kind: "accelerator", accelerator: "F1" }],
  ["macOS: F20 alone", "macos", ev("F20"), { kind: "accelerator", accelerator: "F20" }],
  ["macOS: F12 alone", "macos", ev("F12"), { kind: "accelerator", accelerator: "F12" }],
  [
    "macOS: Shift with an F key",
    "macos",
    ev("F5", { shiftKey: true }),
    { kind: "accelerator", accelerator: "Shift+F5" },
  ],
  [
    "macOS: Ctrl+Shift+Space is not reserved",
    "macos",
    ev("Space", { ctrlKey: true, shiftKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+Shift+Space" },
  ],
  [
    "macOS: Alt+Space is not reserved",
    "macos",
    ev("Space", { altKey: true }),
    { kind: "accelerator", accelerator: "Alt+Space" },
  ],
  [
    "Windows: Ctrl+Alt+K",
    "windows",
    ev("KeyK", { ctrlKey: true, altKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+Alt+K" },
  ],
  [
    "Windows: Ctrl+Shift+Space is not reserved",
    "windows",
    ev("Space", { ctrlKey: true, shiftKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+Shift+Space" },
  ],
  [
    "Windows: Ctrl+Space is not reserved",
    "windows",
    ev("Space", { ctrlKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+Space" },
  ],
  [
    "other: Ctrl+K",
    "other",
    ev("KeyK", { ctrlKey: true }),
    { kind: "accelerator", accelerator: "Ctrl+K" },
  ],
  [
    "other: Super+A is not reserved",
    "other",
    ev("KeyA", { metaKey: true }),
    { kind: "accelerator", accelerator: "Super+A" },
  ],
  ["other: F12 alone", "other", ev("F12"), { kind: "accelerator", accelerator: "F12" }],

  [
    "macOS: ControlLeft alone is pending",
    "macos",
    ev("ControlLeft", { ctrlKey: true }),
    { kind: "pending" },
  ],
  [
    "macOS: MetaLeft alone is pending",
    "macos",
    ev("MetaLeft", { metaKey: true }),
    { kind: "pending" },
  ],
  [
    "Windows: AltLeft alone is pending",
    "windows",
    ev("AltLeft", { altKey: true }),
    { kind: "pending" },
  ],
  [
    "Windows: ShiftLeft with Ctrl held is pending",
    "windows",
    ev("ShiftLeft", { ctrlKey: true, shiftKey: true }),
    { kind: "pending" },
  ],
  [
    "other: MetaLeft alone is pending",
    "other",
    ev("MetaLeft", { metaKey: true }),
    { kind: "pending" },
  ],

  ["macOS: K alone is refused as keys", "macos", ev("KeyK"), { kind: "refused", reason: "keys" }],
  [
    "macOS: Shift+K is refused as keys",
    "macos",
    ev("KeyK", { shiftKey: true }),
    { kind: "refused", reason: "keys" },
  ],
  [
    "macOS: Space alone is refused as keys",
    "macos",
    ev("Space"),
    { kind: "refused", reason: "keys" },
  ],
  [
    "macOS: Shift+Space is refused as keys",
    "macos",
    ev("Space", { shiftKey: true }),
    { kind: "refused", reason: "keys" },
  ],
  [
    "macOS: Ctrl+Escape is refused as keys",
    "macos",
    ev("Escape", { ctrlKey: true }),
    { kind: "refused", reason: "keys" },
  ],
  ["macOS: F21 is refused as keys", "macos", ev("F21"), { kind: "refused", reason: "keys" }],
  [
    "Windows: Shift+K is refused as keys",
    "windows",
    ev("KeyK", { shiftKey: true }),
    { kind: "refused", reason: "keys" },
  ],
  [
    "Windows: Numpad1 with Ctrl is refused as keys",
    "windows",
    ev("Numpad1", { ctrlKey: true }),
    { kind: "refused", reason: "keys" },
  ],

  [
    "macOS: Super+A is reserved",
    "macos",
    ev("KeyA", { metaKey: true }),
    { kind: "refused", reason: "reserved" },
  ],
  [
    "macOS: Super+Q is reserved",
    "macos",
    ev("KeyQ", { metaKey: true }),
    { kind: "refused", reason: "reserved" },
  ],
  [
    "macOS: Super+Space is reserved",
    "macos",
    ev("Space", { metaKey: true }),
    { kind: "refused", reason: "reserved" },
  ],
  [
    "macOS: Ctrl+Space is reserved",
    "macos",
    ev("Space", { ctrlKey: true }),
    { kind: "refused", reason: "reserved" },
  ],
  [
    "macOS: Ctrl+Alt+Space is reserved",
    "macos",
    ev("Space", { ctrlKey: true, altKey: true }),
    { kind: "refused", reason: "reserved" },
  ],
  [
    "macOS: Alt+Super+Space is reserved",
    "macos",
    ev("Space", { altKey: true, metaKey: true }),
    { kind: "refused", reason: "reserved" },
  ],

  [
    "Windows: Ctrl+C is reserved",
    "windows",
    ev("KeyC", { ctrlKey: true }),
    { kind: "refused", reason: "reserved" },
  ],
  [
    "Windows: Alt+F4 is reserved",
    "windows",
    ev("F4", { altKey: true }),
    { kind: "refused", reason: "reserved" },
  ],
  [
    "Windows: Alt+Space is reserved",
    "windows",
    ev("Space", { altKey: true }),
    { kind: "refused", reason: "reserved" },
  ],

  [
    "other: Ctrl+C is reserved",
    "other",
    ev("KeyC", { ctrlKey: true }),
    { kind: "refused", reason: "reserved" },
  ],

  [
    "Windows: Meta+A is refused as win_key",
    "windows",
    ev("KeyA", { metaKey: true }),
    { kind: "refused", reason: "win_key" },
  ],
  [
    "Windows: Meta+Space is refused as win_key",
    "windows",
    ev("Space", { metaKey: true }),
    { kind: "refused", reason: "win_key" },
  ],
  [
    "Windows: MetaLeft alone is refused as win_key",
    "windows",
    ev("MetaLeft", { metaKey: true }),
    { kind: "refused", reason: "win_key" },
  ],
  [
    "Windows: Meta+F5 is refused as win_key",
    "windows",
    ev("F5", { metaKey: true }),
    { kind: "refused", reason: "win_key" },
  ],

  [
    "Windows: F12 alone is refused as f12",
    "windows",
    ev("F12"),
    { kind: "refused", reason: "f12" },
  ],
  [
    "Windows: Ctrl+F12 is refused as f12",
    "windows",
    ev("F12", { ctrlKey: true }),
    { kind: "refused", reason: "f12" },
  ],
  [
    "Windows: Alt+F12 is refused as f12",
    "windows",
    ev("F12", { altKey: true }),
    { kind: "refused", reason: "f12" },
  ],
];

describe("acceleratorFromEvent", () => {
  it.each(cases)("%s", (_label, os, event, expected) => {
    expect(acceleratorFromEvent(event, os)).toEqual(expected);
  });
});
