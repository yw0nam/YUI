import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isTauri: vi.fn<typeof import("../../tauri-env").isTauri>(() => false),
}));

vi.mock(
  "../../tauri-env",
  () => ({ isTauri: mocks.isTauri }) satisfies Partial<typeof import("../../tauri-env")>,
);

const shortcut = vi.hoisted(() => ({
  register: vi.fn<typeof import("@tauri-apps/plugin-global-shortcut").register>(),
  unregister: vi.fn(async () => {}),
  unregisterAll: vi.fn(async () => {}),
}));
vi.mock("@tauri-apps/plugin-global-shortcut", () => shortcut);
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: vi.fn(() => ({ show: async () => {}, setFocus: async () => {} })),
}));

import { createLogger } from "../../logger";
import {
  showAndFocusFromSummon,
  wireGlobalShortcuts,
  wirePeek,
  wirePeekExitTriggers,
} from "./wire-summon";

describe("wirePeek", () => {
  it("returns null and registers nothing outside Tauri", async () => {
    mocks.isTauri.mockReturnValue(false);
    const register = vi.fn();

    const peekState = await wirePeek({ bus: {} as never, register, ensureActive: vi.fn() });

    expect(peekState).toBeNull();
    expect(register).not.toHaveBeenCalled();
  });
});

describe("wirePeekExitTriggers", () => {
  const setup = async () => {
    let focusHandler: ((event: { payload: boolean }) => void) | undefined;
    let awayHandler:
      | ((event: { payload: { manual: boolean; presentation: boolean } }) => void)
      | undefined;
    let active = true;
    const exit = vi.fn(async () => {
      active = false;
    });
    const push = vi.fn();
    const dispose = await wirePeekExitTriggers({
      bus: { push } as never,
      peek: { active: () => active, exit },
      win: {
        onFocusChanged: vi.fn(async (handler) => {
          focusHandler = handler;
          return vi.fn();
        }),
        listen: vi.fn(async (_event, handler) => {
          awayHandler = handler;
          return vi.fn();
        }),
      },
    });
    return {
      exit,
      push,
      dispose,
      focus: (focused: boolean) => focusHandler?.({ payload: focused }),
      away: (state: { manual: boolean; presentation: boolean }) =>
        awayHandler?.({ payload: state }),
      setActive: (next: boolean) => {
        active = next;
      },
    };
  };

  it("pushes exactly one peek exit on focus gain while active", async () => {
    const s = await setup();
    s.focus(true);
    s.focus(true);
    await Promise.resolve();
    expect(s.exit).toHaveBeenCalledTimes(1);
    expect(s.push).toHaveBeenCalledTimes(1);
    expect(s.push).toHaveBeenCalledWith(expect.objectContaining({ event_name: "user.peek_exit" }));
    s.dispose();
  });

  it("ignores focus loss and inactive focus gain", async () => {
    const s = await setup();
    s.focus(false);
    s.setActive(false);
    s.focus(true);
    await Promise.resolve();
    expect(s.exit).not.toHaveBeenCalled();
    expect(s.push).not.toHaveBeenCalled();
    s.dispose();
  });

  it("exits only when the state turns hidden", async () => {
    const s = await setup();
    s.away({ manual: false, presentation: false });
    await Promise.resolve();
    expect(s.exit).not.toHaveBeenCalled();
    s.away({ manual: true, presentation: false });
    await Promise.resolve();
    expect(s.exit).toHaveBeenCalledTimes(1);
    expect(s.push).toHaveBeenCalledTimes(1);
    s.dispose();
  });

  it("removes the focus listener when the Step aside listener setup fails", async () => {
    const unlistenFocus = vi.fn();
    const failure = new Error("step aside listen failed");

    await expect(
      wirePeekExitTriggers({
        bus: { push: vi.fn() } as never,
        peek: { active: () => false, exit: vi.fn() },
        win: {
          onFocusChanged: vi.fn(async () => unlistenFocus),
          listen: vi.fn(async () => {
            throw failure;
          }),
        },
      }),
    ).rejects.toThrow(failure);
    expect(unlistenFocus).toHaveBeenCalledOnce();
  });
});

describe("showAndFocusFromSummon", () => {
  it("awaits peek restoration before focusing and pushes the motion exit", async () => {
    const order: string[] = [];
    const push = vi.fn(() => order.push("push"));
    await showAndFocusFromSummon({
      bus: { push } as never,
      resume: vi.fn(async () => {
        order.push("resume");
      }),
      peek: {
        active: () => true,
        exit: vi.fn(async () => {
          order.push("exit-start");
          await Promise.resolve();
          order.push("exit-end");
        }),
      },
      win: {
        show: vi.fn(async () => {
          order.push("show");
        }),
        setFocus: vi.fn(async () => {
          order.push("focus");
        }),
      },
    });
    expect(order).toEqual(["resume", "show", "exit-start", "exit-end", "push", "focus"]);
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ event_name: "user.peek_exit" }));
  });

  it("still shows and focuses when clearing the holds fails", async () => {
    const order: string[] = [];
    await expect(
      showAndFocusFromSummon({
        bus: { push: vi.fn() } as never,
        resume: vi.fn(async () => {
          throw new Error("step aside unavailable");
        }),
        peek: { active: () => false, exit: vi.fn(async () => {}) },
        win: {
          show: vi.fn(async () => {
            order.push("show");
          }),
          setFocus: vi.fn(async () => {
            order.push("focus");
          }),
        },
      }),
    ).resolves.toBeUndefined();

    expect(order).toEqual(["show", "focus"]);
  });

  it("a summon resumes before it shows", async () => {
    const order: string[] = [];
    await showAndFocusFromSummon({
      bus: { push: vi.fn() } as never,
      resume: vi.fn(async () => {
        order.push("resume");
      }),
      peek: { active: () => false, exit: vi.fn(async () => {}) },
      win: {
        show: vi.fn(async () => {
          order.push("show");
        }),
        setFocus: vi.fn(async () => {
          order.push("focus");
        }),
      },
    });

    expect(order).toEqual(["resume", "show", "focus"]);
  });
});

describe("wireGlobalShortcuts", () => {
  it("ignores the OS accelerator while the input is blocked and summons once it clears", async () => {
    mocks.isTauri.mockReturnValue(true);
    const order: string[] = [];
    let blocked = true;
    const { summonHotkey } = wireGlobalShortcuts({
      summonAccelerator: "CmdOrCtrl+Shift+Y",
      surfaces: { summonInput: () => void order.push("summon") },
      bus: { push: vi.fn() } as never,
      resume: async () => void order.push("resume"),
      peek: { active: () => false, exit: async () => {} },
      isInputBlocked: () => blocked,
      log: createLogger("test"),
    });
    await vi.waitFor(() => expect(shortcut.register).toHaveBeenCalledTimes(1));
    const trigger = shortcut.register.mock.calls[0][1];
    const press = (): void => trigger({ state: "Pressed", shortcut: "CmdOrCtrl+Shift+Y", id: 1 });

    press();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(order).toEqual([]);

    blocked = false;
    press();
    await vi.waitFor(() => expect(order).toEqual(["resume", "summon"]));
    await summonHotkey.dispose();
  });
});
