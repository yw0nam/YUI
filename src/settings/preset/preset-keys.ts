/** Which storage keys belong to a preset, and where a key lives under a given preset. */

/** The built-in preset; its keys are the unprefixed ones every release before presets wrote. */
export const DEFAULT_PRESET_ID = "default";

/** Settings a new preset copies from the one it is created from. */
export const PRESET_COPIED_KEYS: readonly string[] = [
  "yui.endpoints",
  "yui.chat-key",
  "yui.agent",
  "yui.tts",
  "yui.tts-key",
  "yui.speaker",
  "yui.vrm",
  "yui.dominant-hand",
  "yui.camera",
  "yui.filler",
  "yui.tts-params",
];

/** Every key a preset owns: its settings, its chat id, and its conversation. */
export const PRESET_KEYS: readonly string[] = [
  ...PRESET_COPIED_KEYS,
  // A new character starts with no endpoint picks.
  "yui.speaker.endpoints",
  // A preset made from another does not copy it; the card carries the spans instead.
  "yui.active-hours",
  "yui.message-window",
  "yui.chat-id",
  "yui.chat_transcript",
  "yui.signal_history",
  "yui.delegation_history",
  "yui.previous_response_id",
  // Derived by the session store from its base key; it moves with that key.
  "yui.previous_response_id.tool_outputs",
  "yui.context-history",
  "yui.session_diagnostics",
  "yui.previous-turn",
  "yui.overheard",
  "yui.relations",
  "yui.mood",
  "yui.together",
  // Written once by a card import; the bound pet window consumes it at its next boot.
  "yui.greeting-pending",
];

/** The key `key` is stored under while `presetId` is active: `yui.<id>.<rest>` for a preset's own key. */
export function resolveStorageKey(key: string, presetId: string): string {
  if (presetId === DEFAULT_PRESET_ID || !PRESET_KEYS.includes(key)) return key;
  return `yui.${presetId}.${key.slice("yui.".length)}`;
}
