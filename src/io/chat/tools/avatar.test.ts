/**
 * avatar.test.ts — the body_action tool and the yui.look namespace the backend model reaches.
 *
 * body_action is a thin adapter: the schema speaks the model's words, execute hands the arguments
 * to the avatar executor and renders its verdict as the tool's result string.
 */

import { describe, expect, it, vi } from "vitest";
import type { AvatarExecutor } from "../../bridge/inbox/avatar-executor";
import { createAvatarTools, createLookApi } from "./avatar";
import type { ClientTool } from "./client-tools";

function executor(over: Partial<AvatarExecutor> = {}): AvatarExecutor {
  const base = {
    command: vi.fn(async () => ({ ok: true }) as const),
    state: vi.fn(async () => ({
      position: { x: 520, y: 740, monitor: 0 },
      posture: { state: "standing" },
      vrm: { id: "carlotta", label: "Carlotta" },
      moving: false,
    })),
    perchTargets: vi.fn(async () => ({
      windows: [
        { app: "Notes", title: "Shopping", rect: { x: 40, y: 50, width: 300, height: 200 } },
      ],
      edges: ["left", "right"],
    })),
  };
  return { ...base, ...over } as AvatarExecutor;
}

const DISPLAYS = [
  { index: 0, name: "Built-in Retina Display" },
  { index: 1, name: "LG ULTRAFINE" },
];

const toolNamed = (name: string, getExecutor: () => AvatarExecutor | null): ClientTool =>
  createAvatarTools(getExecutor, async () => DISPLAYS).find((tool) => tool.name === name)!;
const createBodyActionTool = (getExecutor: () => AvatarExecutor | null) =>
  toolNamed("body_action", getExecutor);

describe("createAvatarTools", () => {
  it("declares body_action alone", () => {
    expect(
      createAvatarTools(
        () => null,
        async () => [],
      ).map((tool) => tool.name),
    ).toEqual(["body_action"]);
  });
});

describe("body_action — schema", () => {
  const tool = createBodyActionTool(() => null);

  it("tells the model to read the outcome of a timeout through yui.state", () => {
    const description = tool.definition.function.description;
    expect(description).toContain("yui.state.read()");
    expect(description).not.toContain("yui.look.body()");
  });

  it("is a function tool named body_action whose parameters carry every move and its field", () => {
    expect(tool.definition.function.name).toBe("body_action");
    expect(tool.definition.function.description).toMatch(/sit_on_window/);
    expect(tool.definition.function.description).toMatch(/peek/);
    expect(tool.definition.function.description).toMatch(/move_to/);
    expect(tool.definition.function.description).toMatch(/stand/);
    expect(tool.definition.function.description).not.toMatch(/\bbed\b|go_to_bed/);
    expect(tool.definition.function.description).toMatch(/timeout/);
    expect(tool.definition.function.description).toMatch(/look/);

    const props = tool.definition.function.parameters.properties;
    expect(props.action).toMatchObject({
      type: "string",
      enum: ["sit_on_window", "peek", "move_to", "stand"],
    });
    expect(props.app).toMatchObject({ type: "string" });
    expect(props.side).toMatchObject({ type: "string", enum: ["left", "right"] });
    expect(props.spot).toMatchObject({
      type: "string",
      enum: ["center", "top-left", "top-right", "bottom-left", "bottom-right"],
    });
    expect(props.monitor).toMatchObject({ type: ["integer", "string"] });
  });

  it("counts any answer but ok as a failure", () => {
    expect(tool.failed?.("ok")).toBe(false);
    expect(tool.failed?.("busy")).toBe(true);
    expect(tool.failed?.("timeout")).toBe(true);
  });

  it("reports a passing wait as the bare word timeout", () => {
    expect(tool.timeoutResult?.({})).toBe("timeout");
  });
});

describe("body_action — execute", () => {
  it("resolves ok when the move happened", async () => {
    const exec = executor();
    const tool = createBodyActionTool(() => exec);
    await expect(tool.execute({ action: "stand" })).resolves.toBe("ok");
    expect(exec.command).toHaveBeenCalledWith({ action: "stand" });
  });

  it("resolves the executor's failure word", async () => {
    const tool = createBodyActionTool(() =>
      executor({ command: vi.fn(async () => ({ ok: false, reason: "busy" }) as const) }),
    );
    await expect(tool.execute({ action: "move_to", spot: "center" })).resolves.toBe("busy");
  });

  it("resolves the missing field the executor names", async () => {
    const tool = createBodyActionTool(() =>
      executor({ command: vi.fn(async () => ({ error: "missing field app" })) }),
    );
    await expect(tool.execute({ action: "sit_on_window" })).resolves.toBe(
      "error: missing field app",
    );
  });

  it("resolves unsupported when no executor exists yet", async () => {
    const tool = createBodyActionTool(() => null);
    await expect(tool.execute({ action: "stand" })).resolves.toBe("unsupported");
  });

  it.each([1, "LG", "ultrafine"])("moves to the display %s names", async (monitor) => {
    const exec = executor();
    const tool = createBodyActionTool(() => exec);
    await expect(tool.execute({ action: "move_to", spot: "center", monitor })).resolves.toBe("ok");
    expect(exec.command).toHaveBeenCalledWith({ action: "move_to", spot: "center", monitor: 1 });
  });

  it("answers the displays there are when none matches, and does not move her", async () => {
    const exec = executor();
    const tool = createBodyActionTool(() => exec);
    await expect(
      tool.execute({ action: "move_to", spot: "center", monitor: "Dell" }),
    ).resolves.toBe('not_found; displays: 0 "Built-in Retina Display", 1 "LG ULTRAFINE"');
    expect(exec.command).not.toHaveBeenCalled();
  });

  it("answers the apps she can sit on when the named one has no window", async () => {
    const window = (app: string | null) => ({
      app,
      title: null,
      rect: { x: 0, y: 0, width: 10, height: 10 },
    });
    const tool = createBodyActionTool(() =>
      executor({
        command: vi.fn(async () => ({ ok: false, reason: "not_found" }) as const),
        perchTargets: vi.fn(async () => ({
          windows: [window("Code"), window(null), window("Notes"), window("Code")],
          edges: [],
        })),
      }),
    );
    await expect(
      tool.execute({ action: "sit_on_window", app: "Visual Studio Code" }),
    ).resolves.toBe('not_found; windows: "Code", "Notes"');
  });
});

describe("yui.look", () => {
  const signal = new AbortController().signal;

  it("pins the help block to the spec's look declaration, with no trailing newline", () => {
    expect(createLookApi(() => null).declaration).toBe(`  look: {
    /** Windows she can sit on and the sides of the frontmost window she can peek from. */
    perch_targets(): Promise<{ windows: { app: string | null; title: string | null; rect: { x: number; y: number; width: number; height: number } }[]; edges: ("left" | "right")[] } | "error: unsupported">;
  };`);
  });

  it("no longer declares yui.look.body, keeping perch_targets", () => {
    expect(Object.keys(createLookApi(() => null).methods)).toEqual(["perch_targets"]);
  });

  it.each([
    [
      "perch_targets",
      {
        windows: [
          { app: "Notes", title: "Shopping", rect: { x: 40, y: 50, width: 300, height: 200 } },
        ],
        edges: ["left", "right"],
      },
    ],
  ])("%s returns the executor's object, not JSON text", async (method, expected) => {
    const { methods } = createLookApi(() => executor());
    const read = methods[method as "perch_targets"];
    await expect(read(signal)).resolves.toEqual(expected);
  });

  it.each(["perch_targets"])("%s answers error: unsupported with no executor", async (method) => {
    const { methods } = createLookApi(() => null);
    await expect(methods[method as "perch_targets"](signal)).resolves.toBe("error: unsupported");
  });

  it("answers error: <message> when the executor read rejects", async () => {
    const { methods } = createLookApi(() =>
      executor({
        perchTargets: vi.fn(async () => {
          throw new Error("ipc failed");
        }),
      }),
    );
    await expect(methods.perch_targets(signal)).resolves.toBe("error: ipc failed");
  });
});
