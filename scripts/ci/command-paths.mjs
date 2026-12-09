// A path from the webview may name a target; only Rust-held state authorizes access to it.
// Fails on a `#[command]` fn whose parameters carry `FilePath`, `PathBuf`, `&Path`, or a name
// containing `path`, except commands whose allowlist entry states how the path is safe.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ALLOWED_LOCAL_ACCESS_COMMANDS = new Map([
  [
    "src-tauri/src/local_access/commands.rs:local_read_file",
    "gates every read through LocalAccessStore folder access and cap_std::fs::Dir",
  ],
  [
    "src-tauri/src/local_access/commands.rs:local_search_files",
    "gates every search through LocalAccessStore folder access and cap_std::fs::Dir",
  ],
  [
    "src-tauri/src/local_access/commands.rs:local_write_file",
    "gates every write through LocalAccessStore folder access and cap_std::fs::Dir",
  ],
  [
    "src-tauri/src/local_access/commands.rs:local_edit_file",
    "gates every edit through LocalAccessStore folder access and cap_std::fs::Dir",
  ],
  [
    "src-tauri/src/local_access/commands.rs:local_exec",
    "Rust canonicalizes cwd and holds the consent; only an allowance or a Run once answer runs it",
  ],
  [
    "src-tauri/src/terminal/commands.rs:terminal_open",
    "the folder only names the user's own shell's starting directory; no file operation runs on it",
  ],
  [
    "src-tauri/src/terminal/commands.rs:terminal_tool_open",
    "the folder only starts a shell; reading and writing that terminal gates through the terminal access request",
  ],
]);

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".rs")) files.push(p);
  }
};
walk("src-tauri/src");

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const command =
  /#\[(?:tauri::)?command(?:\([^)]*\))?\]\s*pub\s+(?:async\s+)?fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/g;
const pathParam = /FilePath|PathBuf|&\s*Path\b|\w*path\w*\s*:|cwd\s*:/;
const bad = [];
for (const file of files) {
  const src = stripComments(readFileSync(file, "utf8"));
  for (const m of src.matchAll(command)) {
    const key = `${file.replaceAll("\\", "/")}:${m[1]}`;
    if (ALLOWED_LOCAL_ACCESS_COMMANDS.has(key)) continue;
    if (pathParam.test(m[2])) bad.push(`${file}: ${m[1]}(${m[2].trim()})`);
  }
}
if (bad.length) {
  console.error(`a command takes a path from the webview (${bad.length}):\n${bad.join("\n")}`);
  process.exit(1);
}
