/**
 * websocket-turn.test.ts — which WebSocket turns the user stopped.
 *
 * The store is told when a turn goes out on the socket, when one of its renders is accepted, and
 * when the user cuts the reply. Everything outstanding at that moment is cut; a turn opened
 * afterwards starts clean.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { userEnv } from "../test-helpers";
import { createTurnLog } from "./turn";
import { createWebSocketTurns, type WebSocketToolStatusAdmission } from "./websocket-turn";

describe("createWebSocketTurns", () => {
  it("cut marks every turn outstanding at that moment", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.opened("B", "user.text_submitted");
    turns.rendered("A");
    turns.rendered("B");
    turns.cut();

    expect(turns.isCut("A")).toBe(true);
    expect(turns.isCut("B")).toBe(true);
  });

  it("cut returns the ids it swept", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.opened("B", "user.text_submitted");
    turns.rendered("A");
    const swept = turns.cut();
    turns.opened("C", "user.text_submitted");

    expect(swept).toEqual(["A", "B"]);
  });

  it("a turn opened after the cut starts clean", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.opened("B", "user.text_submitted");
    turns.cut();
    turns.opened("C", "user.text_submitted");

    expect(turns.isCut("A")).toBe(true);
    expect(turns.isCut("B")).toBe(true);
    expect(turns.isCut("C")).toBe(false);
  });

  it("a later opened never un-cuts an earlier turn", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.cut();
    turns.opened("C", "user.text_submitted");
    turns.rendered("A");

    expect(turns.isCut("A")).toBe(true);
  });

  it("a cue-only frame keeps its turn live like any other accepted frame", () => {
    const turns = createWebSocketTurns();

    turns.rendered("D");
    turns.cut();

    expect(turns.isCut("D")).toBe(true);
  });

  it("a turn nobody stopped is not cut", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");

    expect(turns.isCut("A")).toBe(false);
  });
});

describe("admit", () => {
  it("cuts a stopped turn without sampling the hold", () => {
    const isHeld = vi.fn(() => true);
    const turns = createWebSocketTurns({ isHeld });
    turns.opened("A", "user.text_submitted");
    turns.cut();

    expect(turns.admit("A")).toBe("cut");
    expect(isHeld).not.toHaveBeenCalled();
  });

  it("plays a remembered client-opened turn without sampling the hold", () => {
    const isHeld = vi.fn(() => true);
    const turns = createWebSocketTurns({ isHeld });
    turns.opened("A", "user.text_submitted");
    turns.ended("A");

    expect(turns.admit("A")).toBe("play");
    expect(isHeld).not.toHaveBeenCalled();
  });

  it("sticks an unsolicited turn to its first sample until it ends or the decisions clear", () => {
    let held = true;
    const turns = createWebSocketTurns({ isHeld: () => held });

    expect(turns.admit("hermes-1")).toBe("held");
    held = false;
    expect(turns.admit("hermes-1")).toBe("held");

    turns.ended("hermes-1");
    expect(turns.admit("hermes-1")).toBe("play");

    held = true;
    expect(turns.admit("hermes-2")).toBe("held");
    turns.clearHeld();
    held = false;
    expect(turns.admit("hermes-2")).toBe("play");
  });

  it("evicts the least recently admitted held decision past 200 turns", () => {
    let held = true;
    const turns = createWebSocketTurns({ isHeld: () => held });

    expect(turns.admit("0")).toBe("held");
    for (let i = 1; i < 200; i++) expect(turns.admit(String(i))).toBe("held");
    expect(turns.admit("0")).toBe("held");
    expect(turns.admit("200")).toBe("held");

    held = false;
    expect(turns.admit("0")).toBe("held");
    expect(turns.admit("1")).toBe("play");
  });
});

describe("admitToolStatus", () => {
  it.each<[string, { suspended: boolean; cut?: boolean }, WebSocketToolStatusAdmission]>([
    [
      "plays a held unsolicited turn's tool status while she is present",
      { suspended: false },
      "play",
    ],
    [
      "suspends a tool status while she is away or the screen is locked",
      { suspended: true },
      "suspended",
    ],
    ["cuts a tool status of a stopped turn", { suspended: false, cut: true }, "cut"],
  ])("%s", (_name, world, expected) => {
    const turns = createWebSocketTurns({
      isHeld: () => true,
      isSuspended: () => world.suspended,
    });
    if (world.cut) {
      turns.opened("A", "user.text_submitted");
      turns.cut();
    }

    expect(turns.admitToolStatus(world.cut ? "A" : "hermes-1")).toBe(expected);
  });

  it("leaves the sticky held decision admit() sampled untouched", () => {
    let held = true;
    const turns = createWebSocketTurns({ isHeld: () => held, isSuspended: () => false });

    expect(turns.admit("hermes-1")).toBe("held");
    expect(turns.admitToolStatus("hermes-1")).toBe("play");
    held = false;
    expect(turns.admit("hermes-1")).toBe("held");
  });
});

describe("cut — background tool turns", () => {
  it("spares a tool-only unsolicited turn when a user message cuts, while cutting opened and rendered turns", () => {
    const turns = createWebSocketTurns();
    turns.opened("A", "user.text_submitted");
    turns.rendered("B");
    turns.toolStatus("bg", "running", "web_search");

    expect(turns.cut({ includeBackgroundTools: false })).toEqual(["A", "B"]);

    expect([turns.isCut("A"), turns.isCut("B"), turns.isCut("bg")]).toEqual([true, true, false]);
    expect(turns.admitToolStatus("bg")).toBe("play");
  });

  it("default cut() sweeps a tool-only unsolicited turn with opened and rendered turns", () => {
    const turns = createWebSocketTurns();
    turns.opened("A", "user.text_submitted");
    turns.rendered("B");
    turns.toolStatus("bg", "running", "web_search");

    expect(turns.cut()).toEqual(["A", "B", "bg"]);
    expect([turns.isCut("A"), turns.isCut("B"), turns.isCut("bg")]).toEqual([true, true, true]);
  });
});

describe("onCut", () => {
  it("hears every turn a cut sweeps, once each, before cut() returns", () => {
    const turns = createWebSocketTurns();
    const heard: string[] = [];
    turns.onCut((turnId) => heard.push(turnId));

    turns.opened("A", "user.text_submitted");
    turns.rendered("hermes-1");
    turns.cut();
    heard.push("returned");

    expect(heard).toEqual(["A", "hermes-1", "returned"]);
  });

  it("hears nothing for a turn an earlier cut already swept", () => {
    const turns = createWebSocketTurns();
    const heard: string[] = [];
    turns.onCut((turnId) => heard.push(turnId));

    turns.opened("A", "user.text_submitted");
    turns.cut();
    turns.cut();

    expect(heard).toEqual(["A"]);
  });

  it("hears nothing once the listener is removed", () => {
    const turns = createWebSocketTurns();
    const heard: string[] = [];
    const off = turns.onCut((turnId) => heard.push(turnId));
    off();

    turns.opened("A", "user.text_submitted");
    turns.cut();

    expect(heard).toEqual([]);
    expect(turns.isCut("A")).toBe(true);
  });

  it("a throwing listener leaves the rest of the sweep going", async () => {
    const turns = createWebSocketTurns();
    const heard: string[] = [];
    turns.onCut(() => {
      throw new Error("the stage is gone");
    });
    turns.onCut((turnId) => heard.push(turnId));

    turns.opened("A", "user.text_submitted");
    turns.opened("B", "user.text_submitted");
    const b = turns.awaitTurnEnd("B");

    expect(() => turns.cut()).not.toThrow();
    expect(heard).toEqual(["A", "B"]);
    expect(turns.isCut("B")).toBe(true);
    await expect(b).resolves.toBe("cut");
  });
});

describe("ended", () => {
  it("keeps a cut turn stopped after its turn_end", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.cut();
    turns.ended("A");

    expect(turns.isCut("A")).toBe(true);
  });

  it("removes a live turn so the cut that follows sweeps nothing", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.rendered("A");
    turns.ended("A");
    turns.cut();

    expect(turns.isCut("A")).toBe(false);
    expect(turns.cutCount()).toBe(0);
  });

  it("changes nothing for an id nobody holds", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");

    expect(() => turns.ended("X")).not.toThrow();
    expect(turns.isCut("A")).toBe(false);
    expect(turns.cutCount()).toBe(0);
  });
});

describe("awaitTurnEnd", () => {
  /** Lets a pending promise settle without asserting on a value it may never have. */
  function watch(promise: Promise<"ended" | "cut">) {
    let settled: "ended" | "cut" | null = null;
    void promise.then((outcome) => {
      settled = outcome;
    });
    return {
      value: async (): Promise<"ended" | "cut" | null> => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        return settled;
      },
    };
  }

  it("stays open across renders until the backend ends the turn", async () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    const wait = watch(turns.awaitTurnEnd("A"));
    turns.rendered("A");
    turns.rendered("A");

    expect(await wait.value()).toBeNull();
  });

  it("another turn's frames leave it open", async () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.opened("B", "user.text_submitted");
    const wait = watch(turns.awaitTurnEnd("A"));
    turns.rendered("B");
    turns.ended("B");

    expect(await wait.value()).toBeNull();
  });

  it("resolves ended when the backend closes the turn", async () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    const wait = turns.awaitTurnEnd("A");
    turns.ended("A");

    await expect(wait).resolves.toBe("ended");
  });

  it("resolves cut for every turn the cut sweeps", async () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.opened("B", "user.text_submitted");
    const a = turns.awaitTurnEnd("A");
    const b = turns.awaitTurnEnd("B");
    turns.cut();

    await expect(a).resolves.toBe("cut");
    await expect(b).resolves.toBe("cut");
  });

  it("fires onFirstRender once across two rendered calls", () => {
    const turns = createWebSocketTurns();
    const firsts: string[] = [];

    turns.opened("A", "user.text_submitted");
    void turns.awaitTurnEnd("A", { onFirstRender: () => firsts.push("first") });
    turns.rendered("A");
    turns.rendered("A");

    expect(firsts).toEqual(["first"]);
  });

  it("fires onFrame on every rendered and on ended", () => {
    const turns = createWebSocketTurns();
    const frames: string[] = [];

    turns.opened("A", "user.text_submitted");
    void turns.awaitTurnEnd("A", { onFrame: () => frames.push("frame") });
    turns.rendered("A");
    turns.rendered("A");
    turns.ended("A");

    expect(frames).toEqual(["frame", "frame", "frame"]);
  });

  it("runs onFirstRender before the render that carries it returns", () => {
    const turns = createWebSocketTurns();
    const order: string[] = [];

    turns.opened("A", "user.text_submitted");
    void turns.awaitTurnEnd("A", { onFirstRender: () => order.push("hook") });
    turns.rendered("A");
    order.push("returned");

    expect(order).toEqual(["hook", "returned"]);
  });

  it("a throwing hook leaves the render going and the wait open", async () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    const wait = watch(
      turns.awaitTurnEnd("A", {
        onFirstRender: () => {
          throw new Error("the renderer is down");
        },
      }),
    );

    expect(() => turns.rendered("A")).not.toThrow();
    turns.ended("A");

    expect(await wait.value()).toBe("ended");
  });

  it("an abandoned wait settles nothing when its turn ends", async () => {
    const turns = createWebSocketTurns();
    const settled: string[] = [];

    turns.opened("A", "user.text_submitted");
    const wait = watch(turns.awaitTurnEnd("A", { onFirstRender: () => settled.push("A") }));
    turns.abandon("A");
    turns.rendered("A");
    turns.ended("A");

    expect(settled).toEqual([]);
    expect(await wait.value()).toBeNull();
  });
});

describe("toolStatus", () => {
  it("runs the waiter's onFrame, then onToolStatus with the state and the tool id", () => {
    const turns = createWebSocketTurns();
    const order: string[] = [];

    turns.opened("A", "user.text_submitted");
    void turns.awaitTurnEnd("A", {
      onFrame: () => order.push("frame"),
      onToolStatus: (state, toolId) => order.push(`tool ${state} ${toolId}`),
    });
    turns.toolStatus("A", "running", "read_file");

    expect(order).toEqual(["frame", "tool running read_file"]);
  });

  it("a turn with no waiter does nothing and throws nothing", () => {
    const turns = createWebSocketTurns();

    expect(() => turns.toolStatus("A", "done", "read_file")).not.toThrow();
  });

  it("a turn known only by a tool status is swept by cut()", () => {
    const turns = createWebSocketTurns();

    turns.toolStatus("A", "running", "read_file");
    const swept = turns.cut();

    expect(swept).toEqual(["A"]);
    expect(turns.isCut("A")).toBe(true);
  });

  it("a tool status of a turn that already ended does not make it live again", () => {
    const turns = createWebSocketTurns();

    turns.opened("A", "user.text_submitted");
    turns.ended("A");
    turns.toolStatus("A", "running", "read_file");

    expect(turns.cut()).toEqual([]);
    expect(turns.isCut("A")).toBe(false);
  });
});

describe("a turn id the backend remembers across a restart", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not cut this session's first turn with the last session's sweep", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_717_000_000_000);
    const lastSession = String(createTurnLog().begin(userEnv()).id);

    const turns = createWebSocketTurns();
    // The backend answers a turn this session never sent, and the user types over it.
    turns.rendered(lastSession);
    turns.cut();

    vi.setSystemTime(1_717_000_000_500);
    const thisSession = String(createTurnLog().begin(userEnv()).id);

    expect(turns.isCut(thisSession)).toBe(false);
  });
});

describe("recent WebSocket identity", () => {
  it("caps live and stopped at the newest 200 turns when no turn_end comes", () => {
    const turns = createWebSocketTurns();
    for (let i = 0; i < 300; i++) turns.opened(String(i), "proactive.tap_bored");
    const swept = turns.cut();

    expect(swept).toHaveLength(200);
    expect(turns.cutCount()).toBe(200);
    expect(turns.isCut("99")).toBe(false);
    expect(turns.isCut("100")).toBe(true);
  });

  it("keeps recent ended identities and evicts the oldest past 200 turns", () => {
    const turns = createWebSocketTurns();
    for (let i = 0; i < 201; i++) {
      turns.opened(String(i), "proactive.tap_bored");
      turns.ended(String(i));
    }
    expect(turns.identity("0")).toEqual({ turn_id: "0", event_name: "backend" });
    expect(turns.identity("1")).toEqual({ turn_id: "1", event_name: "proactive.tap_bored" });
    expect(turns.identity("200")).toEqual({ turn_id: "200", event_name: "proactive.tap_bored" });
  });
});
