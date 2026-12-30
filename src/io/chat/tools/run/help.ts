/** The text help() prints inside a script: the yui API, the settings document generated from the rows, the usage rules. */

import { getIn } from "../../../../settings/agent-access/paths";
import { ROWS, type SettingRow, union } from "../../../../settings/agent-access/rows";
import { FILLER_EMOTION_CHOICES } from "../../../../settings/voice/filler-emotions";

/** What help() prints per row; the io selection rows satisfy it too. */
export type HelpRow = Pick<
  SettingRow,
  | "path"
  | "scope"
  | "access"
  | "labelKey"
  | "type"
  | "values"
  | "valueLabels"
  | "min"
  | "max"
  | "integer"
  | "maxLength"
  | "zeroIsDefault"
  | "zeroNote"
  | "note"
>;

// Where an io-owned value's ids come from; the settings layer cannot name the tool.
const IO_NOTES: Record<string, string> = {
  "privacy.screen_display": "index from yui.info.read().monitors",
};

const YUI_HEAD = `declare const yui: {
  settings: {
    /** This character's settings and the global ones, as one JSON document. */
    read(): Promise<SettingsDoc>;
    /** JSON merge patch (RFC 7396) on that document; list rows take the whole list, null resets character.active_hours and voice.filler.emotions rows; a non-object patch or non-string why answers { "*": "error: ..." }; allow paths wait for the user, 60 s once the card shows. */
    write(patch: object, opts?: { why?: string }): Promise<Record<string, "ok" | "denied" | "no answer" | \`ok: \${string}\` | \`denied: \${string}\` | \`error: \${string}\`>>;
  };
  state: { read(): Promise<{ time: string; timezone: string; body: { posture: { state: "standing" | "sitting" | "peeking" | "dragging" | "walking" | "climbing" | "falling"; seat?: "armchair"; perched_on?: { app?: string; window_title?: string; edge?: "top" | "left" | "right" } }; since: number; for_min: number; place: "desktop" | "settings_stage"; holding: "quit_pill" | "notepad" | null; mouth: "taped" | null; away: "stepped_aside" | "presenting" | "screen_locked" | null; doze?: { for_min: number; woke_min_ago: number | null }; window_push?: { window: string; action: "push" | "kick"; ago_min: number }; position: { x: number; y: number; monitor: number | null } | null; moving: boolean; vrm_id: string | null; vrm_label: string | null }; output: { voice: "on" | "off" | "unreachable"; bubble: "always" | "voice_only" }; frontmost?: { app?: string; window_title?: string; since: number }; do_not_disturb?: { kind: "rest" | "focus" | "off_span"; since?: number; ends_local?: string; waiting?: number; replies?: "written" | "spoken" }; mood: { emotion_id: "sad" | "happy" | "relaxed" | "sleepy" | "angry" | "embarrassed"; intensity: "low" | "medium" | "high"; reason: string; updated_at: number; for_min: number } | null; relations: { target: string; attitude: "hostile" | "cold" | "neutral" | "warm" | "close"; delta: number; why: string; at: number; note?: string }[]; together: { first_met_on: string; day: number } | null; last_together: string | null; characters: { name: string; open: boolean; me: boolean }[]; running_since: string; permissions: { screen_recording: "granted" | "denied" | "unknown" }; decision_model: "connected" | "off" | "refused" | "used_up" | "unreachable"; threads_waiting?: { total: number; by_source: { source: string; count: number }[] } }> };
  info: { read(): Promise<{ os: "macos" | "windows" | "other"; bodies: { id: string; label: string }[]; voices: { id: string; label: string }[]; monitors: { index: number; name?: string; width?: number; height?: number }[] }> };
`;

/** The whole yui_run call ends after this wait. */
export const RUN_WAIT_MS = 121_000;

const YUI_TAIL = `};
/** An image a yui call made; it reaches the model only when the returned value holds it. */
type ImageHandle = { image: number };
/** Waits count: the whole call ends after ${RUN_WAIT_MS / 1000} s, and its logs and answers are then lost. */
declare function setTimeout(fn: (...a: any[]) => void, ms?: number, ...a: unknown[]): number;
declare function clearTimeout(id?: number): void;
declare function help(topic?: \`plugin:\${string}\`): Promise<string>;
declare const console: { log(...a: unknown[]): void };
`;

const LEGEND =
  "// [char|global, direct|allow]: char = this character, global = every character; direct = written at once, allow = waits for the user, 60 s once the card shows.\n";

const RULES = `1. Await every yui call; the returned value is the tool result.
2. Return a JSON value the model reads; no prose around it.
3. Put every setting that needs Allow into one write, with a why the user reads on the card; a second such write while one waits answers an error.
4. Rows marked allow wait for the user; denied or no answer changes nothing.
5. The result lists the answers of every write that finished under writes.
6. After denied or no answer, tell the user in your own words and do not repeat the same write in this turn. Text after ok: or denied: is the user's note to you.
7. Await one call that waits for the user's Allow (a write with allow rows, terminal.read, terminal.write) before you start another.
8. A yui call that fails returns its error text; only a wrong argument throws.
9. Before calling a plugin tool, read each name in its skills with help("plugin:<name>"). To add a plugin, read help("plugin:add-plugin") first.
`;

function typeOf(row: SettingRow | HelpRow): string {
  if (row.type) return row.type;
  if (row.values) return union(row.values);
  if (row.valueLabels) return union(Object.keys(row.valueLabels));
  if ("factory" in row && row.field) {
    const value = getIn(row.factory({ load: () => ({}), save() {} }).get(), row.field);
    if (typeof value === "boolean") return "boolean";
    if (Array.isArray(value)) return "string[]";
    if (typeof value === "number") return "number";
    if (typeof value === "string") return "string";
  }
  return "string";
}

function commentOf(row: SettingRow | HelpRow, t: (key: string) => string): string {
  let comment = `${t(row.labelKey)} [${row.scope}, ${row.access}]`;
  if (row.note) comment += `; ${row.note}`;
  if (row.zeroNote) comment += `; ${row.zeroNote}`;
  else if (row.zeroIsDefault) comment += "; 0 means YUI's default";
  if (row.min !== undefined && row.max !== undefined) {
    comment += `; ${row.min}..${row.max}${row.integer ? " integer" : ""}`;
  }
  if (row.maxLength !== undefined) comment += `; up to ${row.maxLength} characters`;
  const ioNote = IO_NOTES[row.path];
  if (ioNote) comment += `; ${ioNote}`;
  return comment;
}

type Branch = Map<string, Branch | { row: SettingRow | HelpRow }>;

function emit(branch: Branch, indent: string, out: string[], t: (key: string) => string): void {
  for (const [name, child] of branch) {
    if (child instanceof Map) {
      out.push(`${indent}${name}: {`);
      emit(child, `${indent}  `, out, t);
      out.push(`${indent}};`);
      continue;
    }
    out.push(`${indent}/** ${commentOf(child.row, t)} */`);
    out.push(`${indent}${name}: ${typeOf(child.row)};`);
  }
}

function settingsType(t: (key: string) => string, extra: readonly HelpRow[]): string {
  const rows: readonly (SettingRow | HelpRow)[] = extra.length ? [...ROWS, ...extra] : ROWS;
  const root: Branch = new Map();
  for (const row of rows) {
    const keys = row.path.split(".");
    let branch = root;
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i]!;
      const next = branch.get(key);
      if (next instanceof Map) {
        branch = next;
      } else {
        const fresh: Branch = new Map();
        branch.set(key, fresh);
        branch = fresh;
      }
    }
    branch.set(keys[keys.length - 1]!, { row });
  }
  const out: string[] = ["type SettingsDoc = {"];
  emit(root, "  ", out, t);
  out.push("};");
  return out.join("\n");
}

/** `declarations` are the window's namespace blocks, each without a trailing newline. */
export function helpText(
  t: (key: string) => string,
  extra: readonly HelpRow[] = [],
  declarations: readonly string[] = [],
): string {
  const blocks = declarations.map((block) => `${block}\n`).join("");
  const fillerEmotion = `type FillerEmotion = ${union(FILLER_EMOTION_CHOICES)};\n`;
  return `${YUI_HEAD}${blocks}${YUI_TAIL}${LEGEND}${fillerEmotion}${settingsType(t, extra)}\n${RULES}`;
}
