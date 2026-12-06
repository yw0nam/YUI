// Feature slices (scripts/ci/feature-slices.json): the import and shape rules of src/features, and the folders that stay or still wait to move.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import ts from "typescript";

const CONFIG = "scripts/ci/feature-slices.json";
const SEGMENTS = ["io", "dispatcher", "ambient", "ui", "wire"];
const ROOT_ENTRY = /^(?:index|[a-z0-9-]+-window)\.ts$/;
const isRootEntry = (name) => ROOT_ENTRY.test(name);
const base = process.argv[2];
const errors = [];
const fail = (msg) => errors.push(`feature-slices: ${msg}`);
const fatal = (msg) => {
  console.error(`feature-slices: ${msg}`);
  process.exit(1);
};
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const readJson = (text, from) => {
  try {
    return JSON.parse(text);
  } catch (e) {
    return fatal(`${CONFIG} from ${from} is unreadable: ${e.message}`);
  }
};

const config =
  readJson(readFileSync(CONFIG, "utf8"), "the working tree") ?? fatal(`${CONFIG} is empty`);
const { watched = [], stay = [], legacy = [] } = config;
const read = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
if (read.error) fatal(`tsconfig.json is unreadable`);
const { options } = ts.parseJsonConfigFileContent(read.config, ts.sys, ".");
const files = git("ls-files", "--cached", "--others", "--exclude-standard")
  .split("\n")
  .filter((f) => f && existsSync(f));
const isTest = (f) => /\.test\.tsx?$/.test(f) || /test-helpers[^/]*\.tsx?$/.test(f);
const importers = files.filter((f) => /^(?:src|docs\/landing)\/.*\.tsx?$/.test(f) && !isTest(f));

const rel = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "");
const sliceOf = (p) => p.match(/^src\/features\/([^/]+)\//)?.[1] ?? null;
const segmentOf = (p) => {
  const segment = p.split("/")[3];
  return sliceOf(p) && SEGMENTS.includes(segment) ? segment : null;
};
const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

// Relative specifiers only; an asset joins the path, a module goes through the repo's resolution.
function resolveImport(file, spec) {
  if (!spec.startsWith(".")) return null;
  const clean = spec.replace(/\?.*$/, "");
  const ext = extname(clean);
  if (ext && !/^\.(?:ts|tsx|mts|cts)$/.test(ext)) {
    const asset = rel(join(dirname(file), clean));
    return existsSync(asset) ? asset : null;
  }
  const resolved = ts.resolveModuleName(clean, file, options, ts.sys).resolvedModule;
  return resolved ? rel(resolved.resolvedFileName) : null;
}
function importsOf(file) {
  const sf = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found = [];
  const visit = (node) => {
    const spec =
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword &&
            ts.isStringLiteral(node.arguments[0])
          ? node.arguments[0]
          : null;
    if (spec) found.push([spec.text, lineOf(sf, node)]);
    node.forEachChild(visit);
  };
  visit(sf);
  return found;
}
function checkEntry(file) {
  const sf = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  for (const node of sf.statements) {
    const named =
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause);
    if (!named)
      fail(`${file}:${lineOf(sf, node)} holds a declaration other than a named re-export`);
  }
}
if (existsSync("src/features")) {
  for (const entry of readdirSync("src/features", { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const slice = `src/features/${entry.name}`;
    const index = `${slice}/index.ts`;
    if (!existsSync(index)) fail(`${slice} has no index.ts`);
    for (const child of readdirSync(slice, { withFileTypes: true })) {
      if (child.isFile() && isRootEntry(child.name)) continue;
      if (!child.isDirectory() || !SEGMENTS.includes(child.name))
        fail(`${slice}/${child.name} is not a segment folder (${SEGMENTS.join(", ")})`);
    }
    for (const file of files.filter(
      (f) => f.startsWith(`${slice}/`) && f.slice(slice.length + 1).includes("/"),
    )) {
      if (/^index\.tsx?$/.test(file.split("/").pop()))
        fail(`${file} is an index below the slice root`);
    }
    for (const child of readdirSync(slice, { withFileTypes: true })) {
      if (child.isFile() && isRootEntry(child.name)) checkEntry(`${slice}/${child.name}`);
    }
  }
}
for (const file of importers) {
  for (const [spec, line] of importsOf(file)) {
    const target = resolveImport(file, spec);
    if (!target) continue;
    const where = `${file}:${line}`;
    const from = sliceOf(file);
    const to = sliceOf(target);
    if (to) {
      if (
        file.startsWith("src/") &&
        !from &&
        !file.startsWith("src/app/") &&
        !file.startsWith("src/windows/")
      )
        fail(`a base layer imports no slice: ${where}`);
      else if (from && from !== to) fail(`a slice imports no other slice: ${where}`);
      else if (from && from === to) {
        const [a, b] = [segmentOf(file), segmentOf(target)];
        if (a && b && SEGMENTS.indexOf(b) > SEGMENTS.indexOf(a))
          fail(`a segment imports only segments to its left: ${where}`);
      }
      if (
        (file.startsWith("src/app/") ||
          file.startsWith("src/windows/") ||
          file.startsWith("docs/landing/")) &&
        !(
          target.startsWith(`src/features/${to}/`) &&
          isRootEntry(target.slice(`src/features/${to}/`.length))
        )
      )
        fail(
          `import a slice only through its root entries (index.ts, <window>-window.ts): ${where}`,
        );
    } else if (from && (target.startsWith("src/app/") || target.startsWith("src/windows/"))) {
      fail(`a slice imports neither app nor windows: ${where}`);
    }
  }
}
for (const path of stay.filter((p) => legacy.includes(p)))
  fail(`${path} is listed in both stay and legacy`);
for (const path of new Set([...stay, ...legacy])) {
  if (!existsSync(path) || !statSync(path).isDirectory())
    fail(`${path} is listed but gone: remove it from ${stay.includes(path) ? "stay" : "legacy"}`);
}
for (const parent of watched) {
  if (!existsSync(parent)) continue;
  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "__screenshots__") continue;
    const path = `${parent}/${entry.name}`;
    if (!stay.includes(path) && !legacy.includes(path))
      fail(
        `${path} is in neither stay nor legacy: open a slice under src/features/, or list it with the rule-change label`,
      );
  }
}

if (base) {
  let before;
  try {
    before = readJson(git("show", `${base}:${CONFIG}`), base);
  } catch {
    before = null;
  }
  if (before && process.env.FEATURE_SLICES_CHANGE_OK !== "1") {
    const same = (a = [], b = []) => [...a].sort().join("\n") === [...b].sort().join("\n");
    if (!same(before.watched, watched))
      fail(
        `the watched list changed against ${base}: a deliberate change takes FEATURE_SLICES_CHANGE_OK=1`,
      );
    for (const list of ["stay", "legacy"]) {
      for (const path of config[list] ?? []) {
        if (!(before[list] ?? []).includes(path))
          fail(
            `${path} is in ${list} but not in ${base}: a deliberate change takes FEATURE_SLICES_CHANGE_OK=1`,
          );
      }
    }
  }
}
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("feature-slices: imports, slice shape and folder lists hold");
