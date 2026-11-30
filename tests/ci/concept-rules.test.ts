import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 15_000 });

const SCRIPT = resolve(
  fileURLToPath(new URL(".", import.meta.url)),
  "../../scripts/ci/concept-rules.mjs",
);
const RULES = "scripts/ci/concept-rules.json";

type Rule = {
  id: string;
  concept: string;
  owner: string | { library: string };
  patterns: Array<{ regex: string; paths: string[]; exclude?: string[] }>;
  baseline: Array<{ file: string; text: string; count: number }>;
  reason: string;
};
type Files = Record<string, string>;

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function git(repo: string, ...args: string[]): void {
  execFileSync("git", ["-C", repo, ...args], {
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  });
}

function write(repo: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  git(repo, "add", ".");
}

const rulesFile = (rules: Rule[]): Files => ({ [RULES]: JSON.stringify(rules) });

const OWNER_SHEET = "src/check.css";
const ownerSheet = (id = "demo"): Files => ({
  [OWNER_SHEET]: `/* concept-owner: ${id} */\n.yui-check__line {}\n`,
});

const rule = (over: Partial<Rule> = {}): Rule => ({
  id: "demo",
  concept: "a demo concept",
  owner: `${OWNER_SHEET}:.yui-check__line`,
  patterns: [{ regex: "legacy-name", paths: ["src/**"], exclude: [OWNER_SHEET] }],
  baseline: [],
  reason: "https://example.test/issue",
  ...over,
});

/** A repo whose `main` holds `base` and whose branch `feat` adds `head` on top. */
function makeRepo(base: Files, head: Files = {}): string {
  const repo = mkdtempSync(join(tmpdir(), "yui-concept-rules-"));
  cleanups.push(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, "init", "-q", "-b", "main");
  write(repo, { "package.json": '{"dependencies":{"react":"1"}}', ...base });
  git(repo, "commit", "-q", "-m", "base");
  git(repo, "checkout", "-q", "-b", "feat");
  write(repo, { ...head, "touch.txt": "x" });
  git(repo, "commit", "-q", "-m", "head");
  return repo;
}

function run(repo: string, base?: string, env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...(base ? [base] : [])], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, CONCEPT_RULES_CHANGE_OK: "", CONCEPT_RULES_LATER_REASON: "", ...env },
  });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

function expectFails(r: { status: number | null; out: string }, line: RegExp) {
  expect(r.out).toMatch(line);
  expect(r.status).toBe(1);
}

describe("scripts/ci/concept-rules.mjs", () => {
  it("passes a tree that meets every rule", () => {
    const repo = makeRepo({
      ...rulesFile([rule({ baseline: [{ file: "src/a.ts", text: "legacy-name", count: 2 }] })]),
      ...ownerSheet(),
      "src/a.ts": "legacy-name legacy-name\n",
    });
    const r = run(repo);
    expect(r.out).toMatch(/1 rule/);
    expect(r.status).toBe(0);
  });

  describe("an owner is gone", () => {
    it.each([
      [
        "its file is missing",
        { ...rulesFile([rule()]) },
        /demo: owner .* is gone: .*src\/check\.css.*missing/,
      ],
      [
        "its symbol is missing",
        { ...rulesFile([rule()]), [OWNER_SHEET]: "/* concept-owner: demo */\n" },
        /demo: owner .* is gone: symbol/,
      ],
      [
        "its symbol is only the start of another name",
        {
          ...rulesFile([rule()]),
          [OWNER_SHEET]: "/* concept-owner: demo */\n.yui-check__line-x {}\n",
        },
        /demo: owner .* is gone: symbol/,
      ],
      [
        "its marker is missing",
        { ...rulesFile([rule()]), [OWNER_SHEET]: ".yui-check__line {}\n" },
        /demo: owner .* is gone: marker/,
      ],
      [
        "its library is not a dependency",
        { ...rulesFile([rule({ owner: { library: "left-pad" } })]) },
        /demo: owner .* is gone: library left-pad/,
      ],
    ] as Array<[string, Files, RegExp]>)("fails when %s", (_, files, line) => {
      expectFails(run(makeRepo(files)), line);
    });

    it("passes when the library is a dependency", () => {
      const repo = makeRepo(rulesFile([rule({ owner: { library: "react" } })]));
      expect(run(repo).status).toBe(0);
    });
  });

  describe("a pattern matches more than the baseline allows", () => {
    it("fails on a match with no baseline entry", () => {
      const repo = makeRepo({
        ...rulesFile([rule()]),
        ...ownerSheet(),
        "src/a.ts": "legacy-name\n",
      });
      expectFails(run(repo), /demo: src\/a\.ts matches "legacy-name" 1 time, baseline allows 0/);
    });

    it("fails on a second occurrence of a baselined match", () => {
      const repo = makeRepo({
        ...rulesFile([rule({ baseline: [{ file: "src/a.ts", text: "legacy-name", count: 1 }] })]),
        ...ownerSheet(),
        "src/a.ts": "legacy-name\nlegacy-name\n",
      });
      expectFails(run(repo), /demo: src\/a\.ts matches "legacy-name" 2 times, baseline allows 1/);
    });

    it("skips files outside paths and inside exclude", () => {
      const repo = makeRepo({
        ...rulesFile([rule()]),
        [OWNER_SHEET]: "/* concept-owner: demo */\n.yui-check__line {}\nlegacy-name\n",
        "docs/a.md": "legacy-name\n",
      });
      expect(run(repo).status).toBe(0);
    });
  });

  describe("a baseline entry is fixed", () => {
    it.each([
      [
        "fewer matches than listed",
        "legacy-name\n",
        2,
        /demo: src\/a\.ts baseline lists "legacy-name" 2 times, found 1: lower or remove/,
      ],
      [
        "no match at all",
        "clean\n",
        1,
        /demo: src\/a\.ts baseline lists "legacy-name" 1 time, found 0: lower or remove/,
      ],
    ])("fails with %s", (_, body, count, line) => {
      const repo = makeRepo({
        ...rulesFile([rule({ baseline: [{ file: "src/a.ts", text: "legacy-name", count }] })]),
        ...ownerSheet(),
        "src/a.ts": body,
      });
      expectFails(run(repo), line);
    });
  });

  describe("against a base ref", () => {
    const baselined = rule({ baseline: [{ file: "src/a.ts", text: "legacy-name", count: 1 }] });
    const base: Files = {
      ...rulesFile([baselined]),
      ...ownerSheet(),
      "src/a.ts": "legacy-name\n",
      "src/b.ts": "other\n",
    };

    it("passes when the rules are unchanged and no baselined file changed", () => {
      expect(run(makeRepo(base), "main").status).toBe(0);
    });

    it.each([
      [
        "a rule is added",
        rulesFile([baselined, rule({ id: "second", owner: `${OWNER_SHEET}:.yui-check__line` })]),
        /second: rule added/,
      ],
      ["a rule is removed", rulesFile([]), /demo: rule removed/],
      [
        "a pattern changes",
        rulesFile([{ ...baselined, patterns: [{ regex: "legacy", paths: ["src/**"] }] }]),
        /demo: rule changed/,
      ],
      [
        "a baseline entry appears",
        {
          ...rulesFile([
            rule({
              baseline: [
                { file: "src/a.ts", text: "legacy-name", count: 1 },
                { file: "src/b.ts", text: "legacy-name", count: 1 },
              ],
            }),
          ]),
          "src/b.ts": "legacy-name\n",
        },
        /demo: baseline grew for src\/b\.ts "legacy-name": 0 -> 1/,
      ],
    ] as Array<[string, Files, RegExp]>)("fails when %s", (_, head, line) => {
      expectFails(run(makeRepo(base, head), "main"), line);
    });

    it("passes a rule change under CONCEPT_RULES_CHANGE_OK", () => {
      const repo = makeRepo(base, rulesFile([]));
      expect(run(repo, "main", { CONCEPT_RULES_CHANGE_OK: "1" }).status).toBe(0);
    });

    it("takes a base without the rules file as an empty list", () => {
      const repo = makeRepo({ ...ownerSheet() }, rulesFile([rule()]));
      expectFails(run(repo, "main"), /demo: rule added/);
      expect(run(repo, "main", { CONCEPT_RULES_CHANGE_OK: "1" }).status).toBe(0);
    });

    it("is fatal on a base ref that does not exist", () => {
      expectFails(run(makeRepo(base), "no-such-ref"), /no-such-ref/);
    });

    it("is fatal on unreadable rules JSON in the base", () => {
      const repo = makeRepo({ ...base, [RULES]: "{" }, rulesFile([baselined]));
      expectFails(run(repo, "main"), /from main is unreadable/);
    });

    it("is fatal on base rules that parse but are not a list", () => {
      const repo = makeRepo({ ...base, [RULES]: "{}" }, rulesFile([baselined]));
      const r = run(repo, "main");
      expectFails(r, /from main is not a list/);
      expect(r.out).not.toMatch(/\n\s+at /);
    });

    it("names the rule-change label only for a rule change", () => {
      const repo = makeRepo(base, { "src/a.ts": "legacy-name\nlegacy-name\n" });
      const r = run(repo, "main", { CONCEPT_RULES_LATER_REASON: "later" });
      expectFails(r, /demo: src\/a\.ts matches "legacy-name" 2 times, baseline allows 1/);
      expect(r.out).not.toMatch(/rule-change/);
    });

    it("fails when a changed file still holds baseline entries", () => {
      const repo = makeRepo(base, { "src/a.ts": "legacy-name\nmore\n" });
      expectFails(
        run(repo, "main"),
        /demo: src\/a\.ts changed since main and still holds baseline entries/,
      );
    });

    it("passes that change under CONCEPT_RULES_LATER_REASON", () => {
      const repo = makeRepo(base, { "src/a.ts": "legacy-name\nmore\n" });
      expect(run(repo, "main", { CONCEPT_RULES_LATER_REASON: "later: owner agreed" }).status).toBe(
        0,
      );
    });

    it("passes when the changed file's entries are fixed", () => {
      const repo = makeRepo(base, { ...rulesFile([rule()]), "src/a.ts": "clean\n" });
      expect(run(repo, "main").status).toBe(0);
    });
  });
});
