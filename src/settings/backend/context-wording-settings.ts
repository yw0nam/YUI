/**
 * Device-wide sparse overrides for editable `client_context` line wording.
 * Only non-empty, non-default templates are stored under `yui.context-wording`.
 */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

export type ContextWordingKey =
  | "screen_app_switched"
  | "screen_long_session"
  | "cue_note"
  | "milestone"
  | "addressed"
  | "handoff"
  | "relation"
  | "dnd_rest"
  | "dnd_focus"
  | "dnd_off_span"
  | "screenshot_blocked"
  | "waited_intro_one"
  | "waited_intro"
  | "mood_direction";

export type ContextWordingOverrides = Partial<Record<ContextWordingKey, string>>;

export type ContextWordingGroup = "triggers" | "status";

export interface ContextWordingField {
  key: ContextWordingKey;
  group: ContextWordingGroup;
  lockedPrefix: string;
  defaultTemplate: string;
  variables: readonly string[];
  /** The localized placeholder for a field whose template is empty; absent means the template is the placeholder. */
  placeholderKey?: string;
}

export const CONTEXT_WORDING_FIELDS: readonly ContextWordingField[] = [
  {
    key: "screen_app_switched",
    group: "triggers",
    lockedPrefix: "trigger: screen app_switched; ",
    defaultTemplate: "the user {{left_clause}}has been in the frontmost app for {{dwell_min}}min",
    variables: ["left_clause", "from_app", "from_dwell_min", "dwell_min", "app"],
  },
  {
    key: "screen_long_session",
    group: "triggers",
    lockedPrefix: "trigger: screen long_session; ",
    defaultTemplate: "the user {{left_clause}}has been in the frontmost app for {{dwell_min}}min",
    variables: ["left_clause", "from_app", "from_dwell_min", "dwell_min", "app"],
  },
  {
    key: "cue_note",
    group: "triggers",
    lockedPrefix: "cue note ",
    defaultTemplate: "(the user's own intent for this cue): {{context}}",
    variables: ["context"],
  },
  {
    key: "milestone",
    group: "triggers",
    lockedPrefix: "trigger: milestone ",
    defaultTemplate: "{{name}} (fired at {{local_time}})",
    variables: ["name", "local_time"],
  },
  {
    key: "addressed",
    group: "triggers",
    lockedPrefix: "trigger: addressed ",
    defaultTemplate: 'by {{from}}: "{{text}}" ({{age_min}}min ago)',
    variables: ["from", "text", "age_min"],
  },
  {
    key: "handoff",
    group: "triggers",
    lockedPrefix: "trigger: handed ",
    defaultTemplate:
      'over by {{from}}: the user said "{{user_message}}"; {{from}} said "{{text}}" ({{age_min}}min ago)',
    variables: ["from", "user_message", "text", "age_min"],
  },
  {
    key: "relation",
    group: "triggers",
    lockedPrefix: "trigger: relation ",
    defaultTemplate: "toward the user went from {{from}} to {{to}} ({{direction}})",
    variables: ["from", "to", "direction"],
  },
  {
    key: "dnd_rest",
    group: "status",
    lockedPrefix: "do not disturb: ",
    defaultTemplate: "the character is resting at the user's request{{age}}{{ends}}",
    variables: ["age", "ends", "ends_local"],
  },
  {
    key: "dnd_focus",
    group: "status",
    lockedPrefix: "do not disturb: ",
    defaultTemplate: "the character is in a focus session the user started{{age}}{{ends}}",
    variables: ["age", "ends", "ends_local"],
  },
  {
    key: "dnd_off_span",
    group: "status",
    lockedPrefix: "do not disturb: ",
    defaultTemplate: "an active-hours off span holds the character's own turns{{ends}}",
    variables: ["ends", "ends_local"],
  },
  {
    key: "screenshot_blocked",
    group: "status",
    lockedPrefix: "screenshot source: <source> ",
    defaultTemplate: "(not attached: the macOS Screen Recording permission is off)",
    variables: [],
  },
  {
    key: "waited_intro_one",
    group: "status",
    lockedPrefix: "waited: ",
    defaultTemplate:
      "1 candidate is still open; the character has not spoken to it yet and may take it up or not",
    variables: [],
  },
  {
    key: "waited_intro",
    group: "status",
    lockedPrefix: "waited: ",
    defaultTemplate:
      "{{count}} candidates are still open; the character has not spoken to any of them yet and may take up any of them or none",
    variables: ["count"],
  },
  {
    key: "mood_direction",
    group: "status",
    lockedPrefix: "mood direction: ",
    defaultTemplate: "",
    variables: [],
    placeholderKey: "devtools.advanced.wording_field_mood_direction_ph",
  },
];

const FIELD_BY_KEY = new Map<ContextWordingKey, ContextWordingField>(
  CONTEXT_WORDING_FIELDS.map((field) => [field.key, field]),
);

export type ContextWordingStorage = PersistedStorage<ContextWordingOverrides>;

function parseOverrides(loaded: unknown): ContextWordingOverrides | null {
  if (!isPlainObject(loaded)) return null;
  const raw = loaded as Record<string, unknown>;
  const out: ContextWordingOverrides = {};
  for (const field of CONTEXT_WORDING_FIELDS) {
    const value = raw[field.key];
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed !== "" && trimmed !== field.defaultTemplate) {
      out[field.key] = trimmed;
    }
  }
  return out;
}

function sameOverrides(a: ContextWordingOverrides, b: ContextWordingOverrides): boolean {
  return CONTEXT_WORDING_FIELDS.every((field) => a[field.key] === b[field.key]);
}

export function createContextWordingSettings(opts?: { storage?: ContextWordingStorage }) {
  const core = createPersistedStore<ContextWordingOverrides>({
    storage: opts?.storage,
    defaults: {},
    parse: parseOverrides,
    equals: sameOverrides,
  });

  return {
    get: core.get,
    /** The live state without a copy; a render reads one field from it. */
    current: core.current as () => Readonly<ContextWordingOverrides>,

    setField(key: ContextWordingKey, value: string): void {
      const field = FIELD_BY_KEY.get(key);
      if (!field) return;
      const trimmed = value.trim();
      const next = { ...core.current() };
      if (trimmed === "" || trimmed === field.defaultTemplate) {
        delete next[key];
      } else {
        next[key] = trimmed;
      }
      core.commit(next);
    },

    resetField(key: ContextWordingKey): void {
      if (!FIELD_BY_KEY.has(key)) return;
      const next = { ...core.current() };
      delete next[key];
      core.commit(next);
    },

    resetAll(): void {
      // Persist "{}" explicitly so open pet windows accept the empty object on reloadFromStorage().
      core.commit({});
    },

    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type ContextWordingSettingsStore = ReturnType<typeof createContextWordingSettings>;

export function localStorageContextWordingStorage(
  key = "yui.context-wording",
): ContextWordingStorage {
  return localStorageStore<ContextWordingOverrides>(key, { resolve: false });
}
