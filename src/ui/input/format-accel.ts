/**
 * formatAccel — renders an Electron/Tauri-style accelerator string (e.g.
 * "CmdOrCtrl+Shift+Y") for display, platform-appropriate.
 */

const MODIFIER_MAC: Record<string, string> = {
  cmdorctrl: "⌘",
  cmd: "⌘",
  super: "⌘",
  ctrl: "⌃",
  shift: "⇧",
  alt: "⌥",
  option: "⌥",
};

const MODIFIER_NONMAC: Record<string, string> = {
  cmdorctrl: "Ctrl",
  cmd: "Cmd",
  super: "Super",
  ctrl: "Ctrl",
  shift: "Shift",
  alt: "Alt",
  option: "Option",
};

const SPEAK_MAC: Record<string, string> = {
  cmdorctrl: "Command",
  cmd: "Command",
  super: "Command",
  ctrl: "Control",
  shift: "Shift",
  alt: "Option",
  option: "Option",
};

const SPEAK_NONMAC: Record<string, string> = {
  cmdorctrl: "Ctrl",
  cmd: "Win",
  super: "Win",
  ctrl: "Ctrl",
  shift: "Shift",
  alt: "Alt",
  option: "Alt",
};

function parseAccel(accel: string): string[] {
  return accel
    .trim()
    .split("+")
    .map((tok) => tok.trim())
    .filter((tok) => tok.length > 0);
}

function formatToken(tok: string, modifiers: Record<string, string>): string {
  const modifier = modifiers[tok.toLowerCase()];
  if (modifier) return modifier;
  return tok.toLowerCase() === "space" ? "Space" : tok.toUpperCase();
}

export function formatAccel(accel: string, isMac: boolean): string {
  const modifiers = isMac ? MODIFIER_MAC : MODIFIER_NONMAC;
  const parts = parseAccel(accel).map((tok) => formatToken(tok, modifiers));
  return parts.join(isMac ? "" : "+");
}

export function speakAccel(accel: string, isMac: boolean): string {
  const modifiers = isMac ? SPEAK_MAC : SPEAK_NONMAC;
  return parseAccel(accel)
    .map((tok) => formatToken(tok, modifiers))
    .join(" ");
}
