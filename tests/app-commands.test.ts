import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const read = (file: string): string => readFileSync(join(ROOT, file), "utf8");

/** The command names `generate_handler!` registers: the last segment of each `crate::…` path. */
const handler = [...read("src-tauri/src/commands.rs").matchAll(/crate::[\w:]+::(\w+)/g)].map(
  (m) => m[1]!,
);

/** The app manifest's `COMMANDS` list in build.rs. */
const manifest = [
  .../const COMMANDS: &\[&str\] = &\[([^\]]*)\]/
    .exec(read("src-tauri/build.rs"))![1]!
    .matchAll(/"(\w+)"/g),
].map((m) => m[1]!);

/** Every string permission in every capability file. */
const permissions = new Set(
  readdirSync(join(ROOT, "src-tauri/capabilities")).flatMap((file) =>
    (
      JSON.parse(read(`src-tauri/capabilities/${file}`)) as { permissions: unknown[] }
    ).permissions.filter((p): p is string => typeof p === "string"),
  ),
);

/** The capability files whose permissions include `permission`. */
const granting = (permission: string): string[] =>
  readdirSync(join(ROOT, "src-tauri/capabilities"))
    .filter((file) =>
      (
        JSON.parse(read(`src-tauri/capabilities/${file}`)) as { permissions: unknown[] }
      ).permissions.includes(permission),
    )
    .sort();

describe("app command permissions", () => {
  it("reads both lists", () => {
    expect(handler.length).toBeGreaterThan(0);
    expect(manifest.length).toBeGreaterThan(0);
  });

  it("lists every registered command in the app manifest, or the call is refused at runtime", () => {
    expect(handler.filter((name) => !manifest.includes(name))).toEqual([]);
  });

  it("grants every manifest command to some window through allow-<command>", () => {
    expect(
      manifest.filter((name) => !permissions.has(`allow-${name.replaceAll("_", "-")}`)),
    ).toEqual([]);
  });

  it("grants the Step aside and Click-through commands to exactly the pet windows", () => {
    const commands = [
      "step_aside",
      "step_aside_resume",
      "step_aside_presentation",
      "screen_lock_state",
      "set_tray_click_through",
    ];
    for (const command of commands) {
      expect(granting(`allow-${command.replaceAll("_", "-")}`)).toEqual(["step-aside.json"]);
    }
    // Settings windows read the state too, to turn Play off on Body › Motions while she has stepped aside.
    expect(granting("allow-step-aside-state")).toEqual(["settings.json", "step-aside.json"]);
    const stepAside = JSON.parse(read("src-tauri/capabilities/step-aside.json")) as {
      windows: string[];
    };
    expect(stepAside.windows).toEqual(["main", "pet-*"]);
  });

  it("grants the commands that act on the user's terminals only to the Threads window", () => {
    const commands = [
      "terminal_open",
      "terminal_close",
      "terminal_input",
      "terminal_resize",
      "terminal_attach",
      "terminal_answer",
      "terminal_take_back",
    ];
    for (const command of commands) {
      expect(granting(`allow-${command.replaceAll("_", "-")}`)).toEqual(["threads.json"]);
    }
    const threads = JSON.parse(read("src-tauri/capabilities/threads.json")) as {
      windows: string[];
    };
    expect(threads.windows).toEqual(["threads"]);
  });
});
