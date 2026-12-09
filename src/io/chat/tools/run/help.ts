/** The text help() prints inside a script: the yui API, the settings document generated from the rows, the usage rules. */

import { getIn } from "../../../../settings/agent-access/paths";
import { ROWS, type SettingRow, union } from "../../../../settings/agent-access/rows";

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
    /** JSON merge patch (RFC 7396) on that document; list rows take the whole list, null resets character.active_hours; a non-object patch or non-string why answers { "*": "error: ..." }; allow paths wait for the user, 60 s once the card shows. */
    write(patch: object, opts?: { why?: string }): Promise<Record<string, "ok" | "denied" | "no answer" | \`ok: \${string}\` | \`denied: \${string}\` | \`error: \${string}\`>>;
  };
  state: { read(): Promise<{ running_since: string; last_together: string | null; characters: { name: string; open: boolean; me: boolean }[]; permissions: { screen_recording: "granted" | "denied" | "unknown" }; mood: { emotion_id: string; intensity: "low" | "medium" | "high"; reason: string; for_min: number } | null; together: { first_met_on: string; day: number } | null }> };
  info: { read(): Promise<{ os: "macos" | "windows" | "other"; bodies: { id: string; label: string }[]; voices: { id: string; label: string }[]; monitors: { index: number; name?: string; width?: number; height?: number }[] }> };
`;

const YUI_TAIL = `};
/** An image a yui call made; it reaches the model only when the returned value holds it. */
type ImageHandle = { image: number };
declare function help(topic?: \`plugin:\${string}\`): Promise<string>;
declare const console: { log(...a: unknown[]): void };
`;

const LEGEND =
  "// [char|global, direct|allow]: char = this character, global = every character; direct = written at once, allow = waits for the user, 60 s once the card shows.\n";

const RULES = `1. Await every yui call; the returned value is the tool result.
2. Return a JSON value the model reads; no prose around it.
3. Put every setting that needs Allow into one write, with a why the user reads on the card; a second such write while one waits answers an error.
4. Rows marked allow wait for the user; denied or no answer changes nothing.
5. The result lists the answers of every write that finished under writes, one entry per write.
6. After denied or no answer, tell the user in your own words and do not repeat the same write in this turn. Text after ok: or denied: is the user's note to you.
7. Await one call that waits for the user's Allow (a write with allow rows, terminal.read, terminal.write) before you start another.
8. A yui call that fails returns its error text; only a wrong argument throws.
9. Before you call a plugin's tools, read its skill with help("plugin:<name>") when the description lists one; to add a plugin, read help("plugin:add-plugin") first.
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
  return `${YUI_HEAD}${blocks}${YUI_TAIL}${LEGEND}${settingsType(t, extra)}\n${RULES}`;
}
