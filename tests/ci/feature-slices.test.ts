// rule-test: the slice rules are met by fixing the code they name, never by loosening this test (scripts/ci/rule-tests.sh).

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });

const SCRIPT = resolve(
  fileURLToPath(new URL(".", import.meta.url)),
  "../../scripts/ci/feature-slices.mjs",
);
const CONFIG = "scripts/ci/feature-slices.json";
const PASS = "feature-slices: imports, slice shape and folder lists hold";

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

const lists = (legacy: string[] = []): string =>
  JSON.stringify({ watched: ["src/ui"], stay: ["src/ui/controls"], legacy }, null, 2);

/** A legal tree: two slices, one watched parent, and the files each row imports. */
const BASE_TREE = (): Files => ({
  "tsconfig.json": JSON.stringify({
    compilerOptions: {
      target: "es2023",
      module: "esnext",
      moduleResolution: "bundler",
      allowImportingTsExtensions: true,
      jsx: "react-jsx",
      noEmit: true,
    },
  }),
  [CONFIG]: lists(),
  "src/ui/controls/y.ts": "export const y = 1;\n",
  "src/app/z.ts": "export const z = 1;\n",
  "src/features/a/index.ts": 'export { x } from "./ui/x";\n',
  "src/features/a/ui/x.ts": "export const x = 1;\n",
  "src/features/a/ui/y.ts": "export const y = 1;\n",
  "src/features/a/ui/sub/z.ts": "export const z = 1;\n",
  "src/features/a/ambient/w.ts": "export const w = 1;\n",
  "src/features/a/wire/x.ts": "export const wire = 1;\n",
  "src/features/b/index.ts": 'export { y } from "./ui/y";\n',
  "src/features/b/ui/y.ts": "export const y = 1;\n",
});

/** A repo whose `main` holds `base` and whose branch `feat` adds `head` on top. */
function makeRepo(base: Files, head: Files = {}): string {
  const repo = mkdtempSync(join(tmpdir(), "yui-feature-slices-"));
  cleanups.push(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, "init", "-q", "-b", "main");
  write(repo, base);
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
    env: { ...process.env, FEATURE_SLICES_CHANGE_OK: "", ...env },
  });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

type Row = [name: string, edit: (files: Files) => void, line: string | null];

const writes =
  (path: string, content: string) =>
  (files: Files): void => {
    files[path] = content;
  };
const drops =
  (path: string) =>
  (files: Files): void => {
    delete files[path];
  };

describe("scripts/ci/feature-slices.mjs", () => {
  it.each([
    [
      "fails when a slice imports another slice",
      writes("src/features/a/ui/x.ts", 'import { y } from "../../b/ui/y";\n'),
      "feature-slices: a slice imports no other slice: src/features/a/ui/x.ts:1",
    ],
    [
      "passes a same-slice import from a deeper file",
      writes("src/features/a/ui/sub/z.ts", 'import { w } from "../../ambient/w";\n'),
      null,
    ],
    [
      "fails on a dynamic import of another slice",
      writes("src/features/a/ui/x.ts", 'export const x = import("../../b/ui/y");\n'),
      "feature-slices: a slice imports no other slice: src/features/a/ui/x.ts:1",
    ],
    [
      "fails when a slice re-exports another slice",
      writes("src/features/a/ui/x.ts", 'export { y } from "../../b/ui/y";\n'),
      "feature-slices: a slice imports no other slice: src/features/a/ui/x.ts:1",
    ],
    [
      "fails when a base layer imports a slice's stylesheet with a query",
      (files: Files): void => {
        files["src/features/b/ui/y.css"] = "p {}\n";
        files["src/io/x.ts"] = 'import "../features/b/ui/y.css?inline";\n';
      },
      "feature-slices: a base layer imports no slice: src/io/x.ts:1",
    ],
    [
      "passes a JSX text that spells a dynamic import",
      writes("src/features/a/ui/view.tsx", 'export const view = <p>import("../../b/ui/y")</p>;\n'),
      null,
    ],
    [
      "fails when a segment imports a segment to its right",
      writes("src/features/a/ambient/x.ts", 'import { y } from "../ui/y";\n'),
      "feature-slices: a segment imports only segments to its left: src/features/a/ambient/x.ts:1",
    ],
    [
      "passes a segment importing a base layer",
      writes("src/features/a/ambient/x.ts", 'import { y } from "../../../ui/controls/y";\n'),
      null,
    ],
    [
      "passes wire importing ui",
      writes("src/features/a/wire/x.ts", 'import { y } from "../ui/y";\n'),
      null,
    ],
    [
      "fails when a slice imports app",
      writes("src/features/a/ui/x.ts", 'import { z } from "../../../app/z";\n'),
      "feature-slices: a slice imports neither app nor windows: src/features/a/ui/x.ts:1",
    ],
    [
      "fails when a base layer imports a slice",
      writes("src/ui/controls/x.ts", 'import { x } from "../../features/a/index";\n'),
      "feature-slices: a base layer imports no slice: src/ui/controls/x.ts:1",
    ],
    [
      "fails when app reaches inside a slice",
      writes("src/app/x.ts", 'import { y } from "../features/a/ui/y";\n'),
      "feature-slices: import a slice only through its root entries (index.ts, <window>-window.ts): src/app/x.ts:1",
    ],
    [
      "passes app importing a slice index with its extension",
      writes("src/app/x.ts", 'import { x } from "../features/a/index.ts";\n'),
      null,
    ],
    [
      "passes app importing a slice folder",
      writes("src/app/x.ts", 'import { x } from "../features/a";\n'),
      null,
    ],
    [
      "fails when the landing page reaches inside a slice",
      writes("docs/landing/x.ts", 'import { y } from "../../src/features/a/ui/y";\n'),
      "feature-slices: import a slice only through its root entries (index.ts, <window>-window.ts): docs/landing/x.ts:1",
    ],
    [
      "passes the landing page importing a slice index",
      writes("docs/landing/x.ts", 'import { x } from "../../src/features/a/index";\n'),
      null,
    ],
    [
      "passes a window and the landing page importing a slice's window entry",
      (files: Files): void => {
        files["src/features/a/b-window.ts"] = 'export { y } from "./ui/y";\n';
        files["src/windows/b.ts"] = 'import { y } from "../features/a/b-window";\n';
        files["docs/landing/b.ts"] = 'import { y } from "../../src/features/a/b-window";\n';
      },
      null,
    ],
    [
      "fails a window entry that declares a value",
      writes("src/features/a/b-window.ts", "export const k = 1;\n"),
      "feature-slices: src/features/a/b-window.ts:1 holds a declaration other than a named re-export",
    ],
    [
      "fails a slice with no index.ts",
      drops("src/features/a/index.ts"),
      "feature-slices: src/features/a has no index.ts",
    ],
    [
      "fails an index inside a segment",
      writes("src/features/a/ui/index.ts", "export const i = 1;\n"),
      "feature-slices: src/features/a/ui/index.ts is an index below the slice root",
    ],
    [
      "fails an unknown root entry",
      writes("src/features/a/model/m.ts", "export const m = 1;\n"),
      "feature-slices: src/features/a/model is not a segment folder (io, dispatcher, ambient, ui, wire)",
    ],
    [
      "fails an index that re-exports everything",
      writes("src/features/a/index.ts", 'export * from "./ui/x";\n'),
      "feature-slices: src/features/a/index.ts:1 holds a declaration other than a named re-export",
    ],
    [
      "fails an index that declares a value",
      writes("src/features/a/index.ts", "export const k = 1;\n"),
      "feature-slices: src/features/a/index.ts:1 holds a declaration other than a named re-export",
    ],
    [
      "fails an unlisted folder under a watched parent",
      writes("src/ui/new-thing/x.ts", "export const x = 1;\n"),
      "feature-slices: src/ui/new-thing is in neither stay nor legacy: open a slice under src/features/, or list it with the rule-change label",
    ],
    [
      "passes the same folder once listed",
      (files) => {
        files["src/ui/new-thing/x.ts"] = "export const x = 1;\n";
        files[CONFIG] = lists().replace(
          `"src/ui/controls"`,
          `"src/ui/controls", "src/ui/new-thing"`,
        );
      },
      null,
    ],
    [
      "fails a listed folder that is gone",
      writes(CONFIG, lists().replace(`"src/ui/controls"`, `"src/ui/controls", "src/ui/ghost"`)),
      "feature-slices: src/ui/ghost is listed but gone: remove it from stay",
    ],
    [
      "fails a folder in both lists",
      writes(CONFIG, JSON.stringify({ ...JSON.parse(lists()), legacy: ["src/ui/controls"] })),
      "feature-slices: src/ui/controls is listed in both stay and legacy",
    ],
  ] as Row[])("%s", (_, edit, line) => {
    const files = BASE_TREE();
    edit(files);
    const r = run(makeRepo(files));
    if (line === null) {
      expect(r.status, r.out).toBe(0);
      expect(r.out).toContain(PASS);
    } else {
      expect(r.out).toContain(line);
      expect(r.status).toBe(1);
    }
  });

  describe("against a base ref", () => {
    const grown = (): Files => ({
      [CONFIG]: JSON.stringify(
        { watched: ["src/ui"], stay: ["src/ui/controls"], legacy: ["src/ui/old"] },
        null,
        2,
      ),
      "src/ui/old/x.ts": "export const x = 1;\n",
    });

    it.each([
      [
        "fails a legacy entry the base does not have",
        {},
        "feature-slices: src/ui/old is in legacy but not in main: a deliberate change takes FEATURE_SLICES_CHANGE_OK=1",
      ],
      ["passes that entry under FEATURE_SLICES_CHANGE_OK", { FEATURE_SLICES_CHANGE_OK: "1" }, null],
    ] as Array<[string, Record<string, string>, string | null]>)("%s", (_, env, line) => {
      const r = run(makeRepo(BASE_TREE(), grown()), "main", env);
      if (line === null) {
        expect(r.status, r.out).toBe(0);
        expect(r.out).toContain(PASS);
      } else {
        expect(r.out).toContain(line);
        expect(r.status).toBe(1);
      }
    });
  });
});
