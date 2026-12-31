import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PYTHON } from "./command-paths";

const SCRIPT = fileURLToPath(
  new URL("../skills/yui-routine/scripts/meeting_reminder.py", import.meta.url),
);
const REVIEW = {
  id: "a1",
  start: "2026-12-22T16:15:00+09:00",
  say: "Design review starts at 16:15.",
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "yui-meetings-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(args: string[], input = "") {
  const { status, stdout, stderr } = spawnSync(
    PYTHON,
    [SCRIPT, "--plan", join(dir, "meetings.json"), ...args],
    { input, encoding: "utf8" },
  );
  return { status, stdout: stdout.trim(), stderr };
}
const plan = (...meetings: object[]) => run(["plan"], JSON.stringify(meetings));
const dueAt = (time: string) => run(["due", "--now", `2026-12-22T${time}+09:00`]).stdout;

describe("the meeting reminder script", () => {
  it("prints the marked reminder once, within five minutes before the start", () => {
    expect(plan(REVIEW).status).toBe(0);
    expect(dueAt("16:09:59")).toBe("");
    expect(dueAt("16:10:00")).toBe("[TIME_SENSITIVE] Design review starts at 16:15.");
    expect(dueAt("16:11:00")).toBe("");
  });

  it("stays quiet about a told meeting after the next planning run words it anew", () => {
    plan(REVIEW);
    dueAt("16:10:00");
    plan({ ...REVIEW, say: "The design review is at 16:15." });
    expect(dueAt("16:11:00")).toBe("");
  });

  it("follows a meeting that moved and drops one that was cancelled", () => {
    plan(REVIEW, { id: "b2", start: "2026-12-22T17:00:00+09:00", say: "Sync starts at 17:00." });
    dueAt("16:10:00");
    plan({ ...REVIEW, start: "2026-12-22T18:00:00+09:00", say: "Design review starts at 18:00." });
    expect(dueAt("16:56:00")).toBe("");
    expect(dueAt("17:56:00")).toBe("[TIME_SENSITIVE] Design review starts at 18:00.");
  });

  it("tells two meetings that start together in one line, with one mark", () => {
    plan(REVIEW, { ...REVIEW, id: "b2", say: "Sync\nstarts at 16:15." });
    expect(dueAt("16:12:00")).toBe(
      "[TIME_SENSITIVE] Design review starts at 16:15. Sync starts at 16:15.",
    );
  });

  it("prints nothing with no plan, for a meeting that has started, and after one", () => {
    expect(run(["due"])).toMatchObject({ status: 0, stdout: "" });
    plan(REVIEW);
    expect(dueAt("16:15:00")).toBe("");
  });

  it("refuses a plan it cannot read later and keeps the one it has", () => {
    plan(REVIEW);
    const refused = plan({
      id: "b2",
      start: "2026-12-22T16:30:00",
      say: "Sync starts at 16:30.",
    });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain("start");
    expect(dueAt("16:10:00")).toBe("[TIME_SENSITIVE] Design review starts at 16:15.");
  });
});
