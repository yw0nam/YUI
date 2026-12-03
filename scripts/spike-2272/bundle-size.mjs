// Spike #2272 (throwaway): gzip bytes a window must load = its entry script + every
// modulepreload chunk its HTML names. Vite writes one modulepreload per static dep, so the
// sum covers the entry's whole static graph and nothing lazy.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const dir = resolve(process.argv[2] ?? "dist");
// main is index.html; the rest are name.html.
const windows = [
  ["main", "index.html"],
  ["settings", "settings.html"],
  ["message", "message.html"],
  ["unified", "unified.html"],
  ["devtools", "devtools.html"],
  ["threads", "threads.html"],
  ["character-menu", "character-menu.html"],
];

const sizes = (html) => {
  const files = [
    ...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g),
    ...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g),
  ]
    .map((m) => m[1].replace(/^\//, ""))
    .filter((f, i, all) => all.indexOf(f) === i);
  let bytes = 0;
  for (const file of files) {
    const path = join(dir, file);
    if (!existsSync(path)) throw new Error(`missing ${path}`);
    bytes += gzipSync(readFileSync(path)).length;
  }
  return { bytes, chunks: files.length };
};

const rows = [];
for (const [name, file] of windows) {
  rows.push({ window: name, ...sizes(readFileSync(join(dir, file), "utf8")) });
}
console.log(JSON.stringify({ dir, rows }, null, 2));
