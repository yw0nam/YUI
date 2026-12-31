// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UtteranceIdentity } from "../../../../contract";
import type {
  SpeechAction,
  SpeechActionOptions,
} from "../../../../io/bridge/message/message-remote";
import type { ArtifactPayload } from "../../io/artifact-types";
import { wireArtifactWindow } from "./wire-artifact-window";

interface FakeWin {
  label: string;
  destroyed: boolean;
  outerPosition: ReturnType<typeof vi.fn>;
  outerSize: ReturnType<typeof vi.fn>;
  scaleFactor: ReturnType<typeof vi.fn>;
  setPosition: ReturnType<typeof vi.fn>;
  setSize: ReturnType<typeof vi.fn>;
  show: ReturnType<typeof vi.fn>;
  hide: ReturnType<typeof vi.fn>;
  onMoved: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  once: ReturnType<typeof vi.fn>;
}

const hoisted = vi.hoisted(() => {
  const windows = new Map<string, FakeWin>();
  const ownListeners = new Map<string, Set<(event: { payload: unknown }) => void>>();
  const shown: ArtifactPayload[] = [];
  const envelope = (payload: unknown) => ({
    __preset: "default",
    __src: "artifact-window-test",
    __kind: "artifact",
    payload,
  });
  const makeWin = (
    label: string,
    frame: { x: number; y: number; width: number; height: number },
  ) => {
    const win: FakeWin = {
      label,
      destroyed: false,
      outerPosition: vi.fn(async () => ({ x: frame.x, y: frame.y })),
      outerSize: vi.fn(async () => ({ width: frame.width, height: frame.height })),
      scaleFactor: vi.fn(async () => 1),
      setPosition: vi.fn(async () => {}),
      setSize: vi.fn(async () => {}),
      show: vi.fn(async () => {}),
      hide: vi.fn(async () => {}),
      onMoved: vi.fn(async () => () => {}),
      destroy: vi.fn(async () => {
        win.destroyed = true;
        windows.delete(label);
      }),
      once: vi.fn(async () => () => {}),
    };
    windows.set(label, win);
    return win;
  };
  return {
    windows,
    ownListeners,
    shown,
    envelope,
    makeWin,
    deliver(op: unknown) {
      const event = { payload: envelope(op) };
      for (const cb of ownListeners.get("yui://artifact-op") ?? []) cb(event);
    },
    reset() {
      windows.clear();
      ownListeners.clear();
      shown.length = 0;
    },
  };
});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: { options?: { label?: string } }) => {
    if (cmd === "create_app_window") {
      hoisted.makeWin(String(args?.options?.label ?? ""), {
        x: 532,
        y: 100,
        width: 436,
        height: 476,
      });
      return null;
    }
    if (cmd === "window_frame_logical") {
      return {
        outer: { x: 532, y: 100, width: 436, height: 476 },
        content: { x: 532, y: 100, width: 436, height: 476 },
      };
    }
    return null;
  }),
}));

const monitor = {
  name: "one",
  scaleFactor: 1,
  position: { x: 0, y: 0 },
  size: { width: 1920, height: 1080 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } },
};

vi.mock("@tauri-apps/api/window", () => ({
  availableMonitors: async () => [monitor],
  primaryMonitor: async () => monitor,
  getCurrentWindow: () => hoisted.makeWin("pet", { x: 200, y: 120, width: 400, height: 600 }),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: vi.fn(async (label: string) => hoisted.windows.get(label) ?? null),
  },
  getCurrentWebviewWindow: () => {
    return {
      label: "pet",
      listen: (name: string, cb: (event: { payload: unknown }) => void) => {
        const set = hoisted.ownListeners.get(name) ?? new Set();
        hoisted.ownListeners.set(name, set);
        set.add(cb);
        return () => {
          set.delete(cb);
        };
      },
    };
  },
}));

vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn(async () => {}),
  emitTo: vi.fn(async (_target: string, name: string, raw: unknown) => {
    if (name !== "yui://artifact-show") return;
    const payload = (raw as { payload: ArtifactPayload }).payload;
    hoisted.shown.push(payload);
    const op = { op: "presented", generation: payload.generation, version: payload.version };
    queueMicrotask(() => hoisted.deliver(op));
  }),
}));

const INPUT = { title: "Plan", kind: "markdown" as const, content: "# Plan" };
const LINE: UtteranceIdentity = { turn_id: "t1", event_name: "focus.ended" };
const BUTTONS = ["Show it", "Not now"];
const OPTIONS: SpeechActionOptions = { for: LINE, expiresMs: 60_000 };

function setup() {
  const ends = new Set<(identity: UtteranceIdentity, ended: "complete" | "interrupted") => void>();
  const rests = new Set<() => void>();
  const eventNames = new Map<string, string>();
  let brk: { focusStartedAt: number } | null = { focusStartedAt: 1000 };
  const calls: { actions: readonly SpeechAction[]; opts: SpeechActionOptions | undefined }[] = [];
  const surfaces = {
    showSpeechActions: vi.fn((actions: readonly SpeechAction[], opts?: SpeechActionOptions) => {
      calls.push({ actions, opts });
    }),
    hideSpeech: vi.fn(),
  };
  const logs: [string, Record<string, unknown>][] = [];
  const spy = vi.spyOn(console, "info").mockImplementation((line: unknown, ...args: unknown[]) => {
    const match = /^\[YUI\]\[wire-artifact-window\] (\S+)$/.exec(String(line));
    if (match) logs.push([match[1], (args[0] ?? {}) as Record<string, unknown>]);
  });
  const mount = document.body.appendChild(document.createElement("div"));
  const wire = wireArtifactWindow({
    presetId: null,
    name: () => "Haneul",
    chipMount: mount,
    openUrl: vi.fn(async () => {}),
  });
  wire.bindOffer({
    turns: {
      identity: (turnId): UtteranceIdentity => ({
        turn_id: turnId,
        event_name: eventNames.get(turnId) ?? "focus.ended",
      }),
      isUnsolicited: () => false,
    },
    activeHours: {
      focusBreak: () => brk,
      isFocusOn: () => false,
      subscribeRest: (cb) => {
        rests.add(cb);
        return () => {
          rests.delete(cb);
        };
      },
    },
    voice: {
      onUtteranceEnd: (cb) => {
        ends.add(cb);
        return () => {
          ends.delete(cb);
        };
      },
    },
    surfaces,
  });
  return {
    wire,
    tool: wire.tool,
    logs: () => logs,
    trace: () => calls.map(({ actions, opts }) => ({ labels: actions.map((a) => a.label), opts })),
    end: (identity: UtteranceIdentity, ended: "complete" | "interrupted" = "complete") => {
      for (const cb of ends) cb(identity, ended);
    },
    setBreak: (next: { focusStartedAt: number } | null) => {
      brk = next;
    },
    tickRest: () => {
      for (const cb of rests) cb();
    },
    setEvent: (turnId: string, eventName: string) => {
      eventNames.set(turnId, eventName);
    },
    cleanup: () => {
      spy.mockRestore();
      wire.dispose();
      mount.remove();
    },
  };
}

const settle = async (ticks = 3): Promise<void> => {
  for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

let active: ReturnType<typeof setup> | null = null;

beforeEach(() => {
  hoisted.reset();
  localStorage.clear();
  vi.stubGlobal("__TAURI_INTERNALS__", {});
});

afterEach(() => {
  active?.cleanup();
  active = null;
  vi.unstubAllGlobals();
});

it("offers a sheet, opens a spoken yes by id and logs it, and clearHistory drops the held offer", async () => {
  const s = setup();
  active = s;
  // Resolves the module mock before the bridge's dynamic import.
  await import("@tauri-apps/api/webviewWindow");
  const first = await s.tool.execute({ ...INPUT, open: false }, undefined, { turnId: "t1" });
  expect(typeof first).toBe("string");
  const firstText = typeof first === "string" ? first : "";
  expect(firstText).toMatch(/^ok: offered \S+$/);
  const id = firstText.slice("ok: offered ".length);
  s.end(LINE);
  expect(s.trace()).toEqual([{ labels: BUTTONS, opts: OPTIONS }]);

  const pending = s.tool.execute({ ...INPUT, artifact_id: id }, undefined, { turnId: "t2" });
  await settle(2);
  hoisted.deliver({ op: "ready" });
  for (let i = 0; i < 10 && hoisted.shown.length === 0; i++) await settle(1);
  const shown = await pending;
  expect({ shown, trace: s.trace(), log: s.logs() }).toEqual({
    shown: `ok: shown ${id}`,
    trace: [
      { labels: BUTTONS, opts: OPTIONS },
      { labels: [], opts: { for: LINE } },
    ],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_opened", { id, via: "turn" }],
    ],
  });

  s.setBreak({ focusStartedAt: 2000 });
  s.tickRest();
  s.setEvent("t2", "focus.ended");
  const second = await s.tool.execute({ ...INPUT, open: false }, undefined, { turnId: "t2" });
  expect(typeof second).toBe("string");
  const secondText = typeof second === "string" ? second : "";
  expect(secondText).toMatch(/^ok: offered \S+$/);
  const secondId = secondText.slice("ok: offered ".length);
  s.end({ turn_id: "t2", event_name: "focus.ended" });
  s.wire.clearHistory();

  expect(s.trace().at(-1)).toEqual({
    labels: [],
    opts: { for: { turn_id: "t2", event_name: "focus.ended" } },
  });
  expect(s.logs().at(-1)).toEqual(["artifact_offer_dropped", { id: secondId, reason: "reset" }]);
});
