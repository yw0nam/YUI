import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BASH } from "../command-paths";

vi.setConfig({ testTimeout: 15_000 });

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "../..");
const PKG_RUN = join(ROOT, "scripts/pkg-run.sh");

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function script(path: string, body: string): void {
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

/**
 * A package whose .nvmrc names Node 99, a PATH whose `node` reports 22 and whose `npm` logs its call and
 * makes node_modules, and an NVM_DIR whose `nvm use 99` puts a `node` reporting 99 first on PATH.
 */
function fixture(opts: { nvm: boolean }) {
  const pkg = tmp("yui-pkg-");
  writeFileSync(join(pkg, ".nvmrc"), "99\n");
  const log = join(pkg, "calls.log");
  const bin = tmp("yui-bin-");
  script(join(bin, "node"), `echo 22`);
  script(join(bin, "npm"), `echo "npm $* under $(node)" >> "${log}"; mkdir -p node_modules`);
  const nvmDir = tmp("yui-nvm-");
  if (opts.nvm) {
    const node99 = join(nvmDir, "v99");
    mkdirSync(node99);
    script(join(node99, "node"), `echo 99`);
    writeFileSync(
      join(nvmDir, "nvm.sh"),
      `nvm() { [ "$1 $3" = "use 99" ] || return 3; PATH="${node99}:$PATH"; }\n`,
    );
  }
  const env = { ...process.env, PATH: `${bin}:/usr/bin:/bin`, NVM_DIR: nvmDir };
  return { pkg, log, env };
}

describe("scripts/pkg-run.sh", () => {
  it("installs a package's node_modules and runs its command under the Node its .nvmrc names", () => {
    const { pkg, log, env } = fixture({ nvm: true });
    const r = spawnSync(
      BASH,
      [PKG_RUN, pkg, "bash", "-c", `echo "run under $(node)" >> calls.log`],
      {
        encoding: "utf8",
        env,
      },
    );
    expect(r.status).toBe(0);
    expect(readFileSync(log, "utf8")).toBe("npm ci --silent under 99\nrun under 99\n");
  });

  it("stops with the version to install when nvm is missing", () => {
    const { pkg, env } = fixture({ nvm: false });
    const r = spawnSync(BASH, [PKG_RUN, pkg, "true"], { encoding: "utf8", env });
    expect({ status: r.status, stderr: r.stderr.trim() }).toEqual({
      status: 2,
      stderr: `pkg-run: ${pkg} needs Node 99 (.nvmrc); install nvm, then: nvm install 99`,
    });
  });
});
