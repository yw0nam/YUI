/** The add-plugin skill YUI ships, its name and description read from the SKILL.md the host serves. */

import text from "../../../src-tauri/src/mcp_host/add_plugin/SKILL.md?raw";

/** The frontmatter value of `key` in a `SKILL.md`, or "" when unset. */
function frontmatterField(source: string, key: string): string {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? "";
  const line = front.split(/\r?\n/).find((line) => line.startsWith(`${key}:`));
  return line?.slice(key.length + 1).trim() ?? "";
}

/** The built-in skill's name and description. */
export const builtinSkill = {
  name: frontmatterField(text, "name"),
  description: frontmatterField(text, "description"),
};
