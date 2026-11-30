// One-way-per-concept rules (scripts/ci/concept-rules.json): an owner, forbidden patterns, and a shrink-only baseline of the violations that remain.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const RULES = "scripts/ci/concept-rules.json";
const base = process.argv[2];
const errors = [];
const fail = (id, msg) => errors.push(`concept-rules: ${id}: ${msg}`);
const fatal = (msg) => {
  console.error(`concept-rules: ${msg}`);
  process.exit(1);
};
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const readRules = (text, from) => {
  let rules;
  try {
    rules = JSON.parse(text);
  } catch (e) {
    return fatal(`${RULES} from ${from} is unreadable: ${e.message}`);
  }
  return Array.isArray(rules) ? rules : fatal(`${RULES} from ${from} is not a list`);
};
// A name ends where the next character cannot continue an identifier.
const holds = (text, name) =>
  new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_-])`).test(text);

function glob(pattern) {
  const body = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\/|\*\*|\*/g, (s) => (s === "**/" ? "(?:.*/)?" : s === "**" ? ".*" : "[^/]*"));
  return new RegExp(`^${body}$`);
}
const anyGlob = (globs, file) => (globs ?? []).some((g) => glob(g).test(file));
const times = (n) => `${n} time${n === 1 ? "" : "s"}`;
const entryKey = (rule, file, text) => `${rule}\t${file}\t${text}`;

const rules = readRules(readFileSync(RULES, "utf8"), "the working tree");
const files = git("ls-files", "--cached", "--others", "--exclude-standard")
  .split("\n")
  .filter((f) => f && existsSync(f));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));

for (const { id, owner } of rules) {
  const gone = (why) => fail(id, `owner ${JSON.stringify(owner)} is gone: ${why}`);
  if (typeof owner === "object") {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    if (!(owner.library in deps)) gone(`library ${owner.library} is not in package.json`);
    continue;
  }
  const at = owner.lastIndexOf(":");
  const [file, symbol] = [owner.slice(0, at), owner.slice(at + 1)];
  const text = existsSync(file) ? readFileSync(file, "utf8") : null;
  if (text === null) gone(`${file} is missing`);
  else if (!holds(text, symbol)) gone(`symbol ${symbol} is missing from ${file}`);
  else if (!holds(text, `concept-owner: ${id}`))
    gone(`marker "concept-owner: ${id}" is missing from ${file}`);
}

for (const { id, patterns, baseline } of rules) {
  const found = new Map();
  for (const { regex, paths, exclude } of patterns) {
    for (const file of files.filter((f) => anyGlob(paths, f) && !anyGlob(exclude, f))) {
      for (const [text] of readFileSync(file, "utf8").matchAll(new RegExp(regex, "g"))) {
        const key = entryKey(id, file, text);
        found.set(key, (found.get(key) ?? 0) + 1);
      }
    }
  }
  const listed = new Map(baseline.map((e) => [entryKey(id, e.file, e.text), e.count]));
  for (const [key, n] of found) {
    const [, file, text] = key.split("\t");
    const allowed = listed.get(key) ?? 0;
    if (n > allowed) fail(id, `${file} matches "${text}" ${times(n)}, baseline allows ${allowed}`);
  }
  for (const [key, count] of listed) {
    const [, file, text] = key.split("\t");
    const n = found.get(key) ?? 0;
    if (n < count)
      fail(
        id,
        `${file} baseline lists "${text}" ${times(count)}, found ${n}: lower or remove the entry`,
      );
  }
}

if (base) {
  let from;
  try {
    from = git("merge-base", base, "HEAD").trim();
  } catch {
    fatal(`base ref ${base} is not a commit with a merge base`);
  }
  let baseText;
  try {
    baseText = git("show", `${from}:${RULES}`);
  } catch {
    baseText = "[]";
  }
  const baseRules = readRules(baseText, base);

  if (process.env.CONCEPT_RULES_CHANGE_OK !== "1") {
    const listed = errors.length;
    const before = new Map(baseRules.map((r) => [r.id, r]));
    const shape = (r) => JSON.stringify([r.owner, r.patterns, r.reason]);
    for (const r of rules) {
      if (!before.has(r.id)) fail(r.id, "rule added");
      else if (shape(before.get(r.id)) !== shape(r)) fail(r.id, "rule changed");
    }
    for (const id of before.keys()) if (!rules.some((r) => r.id === id)) fail(id, "rule removed");
    for (const r of rules) {
      const was = new Map(
        (before.get(r.id)?.baseline ?? []).map((e) => [`${e.file}\t${e.text}`, e.count]),
      );
      for (const e of r.baseline) {
        const prev = was.get(`${e.file}\t${e.text}`) ?? 0;
        if (e.count > prev)
          fail(r.id, `baseline grew for ${e.file} "${e.text}": ${prev} -> ${e.count}`);
      }
    }
    if (errors.length > listed)
      errors.push("concept-rules: a deliberate rule change takes the rule-change PR label");
  }

  if (!process.env.CONCEPT_RULES_LATER_REASON) {
    const changed = new Set(git("diff", "--no-renames", "--name-only", from).split("\n"));
    for (const { id, baseline } of rules) {
      for (const file of new Set(baseline.map((e) => e.file))) {
        if (changed.has(file))
          fail(
            id,
            `${file} changed since ${base} and still holds baseline entries: fix them, or apply the refactor-later label with a "Refactor later:" line in the PR body`,
          );
      }
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(
  `concept-rules: ${rules.length} rule${rules.length === 1 ? "" : "s"}, owners present, no match beyond its baseline`,
);
