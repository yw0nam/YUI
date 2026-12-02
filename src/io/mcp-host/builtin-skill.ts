/** The add-plugin skill YUI ships, read from the same SKILL.md the host serves. */

import text from "../../../src-tauri/src/mcp_host/add_plugin/SKILL.md?raw";

/** A `SKILL.md` frontmatter value, read as `manifest.rs` reads it. */
function frontmatterField(source: string, key: string): string {
  const lines = source.split(/\r?\n/);
  if ((lines[0] ?? "").trimEnd() !== "---") return "";
  const front: string[] = [];
  for (const line of lines.slice(1)) {
    if (line.trimEnd() === "---") break;
    front.push(line);
  }
  for (const line of front) {
    if (!line.startsWith(`${key}:`)) continue;
    const value = unquote(line.slice(key.length + 1).trim());
    if (value !== "") return value;
  }
  return "";
}

/** A quoted frontmatter value without its quotes, else the text as it sits. */
function unquote(value: string): string {
  if (value.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      return typeof parsed === "string" ? parsed : value;
    } catch {
      return value;
    }
  }
  return /^'(.*)'$/.exec(value)?.[1]?.replaceAll("''", "'") ?? value;
}

/** The built-in skill's name, description and argument hint. */
export const builtinSkill = {
  name: frontmatterField(text, "name"),
  description: frontmatterField(text, "description"),
  argumentHint: frontmatterField(text, "argument-hint"),
};
