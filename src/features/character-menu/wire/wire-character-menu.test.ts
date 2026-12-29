// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Her 2x monitor as Tauri reports it: physical px at its own scale. */
const MONITOR = {
  position: { x: 0, y: 0 },
  size: { width: 2880, height: 1800 },
  workArea: { position: { x: 0, y: 50 }, size: { width: 2880, height: 1750 } },
  scaleFactor: 2,
};
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({}),
  availableMonitors: async () => [MONITOR],
  primaryMonitor: async () => MONITOR,
}));

import { wireCharacterMenu } from "./wire-character-menu";

type Deps = Parameters<typeof wireCharacterMenu>[0];

let stage: HTMLElement;
let overlay: HTMLElement;
const teardowns: Array<() => void> = [];

beforeEach(() => {
  document.body.innerHTML = "";
  stage = document.createElement("div");
  overlay = document.createElement("div");
  document.body.append(stage, overlay);
});
afterEach(() => {
  for (const teardown of teardowns.splice(0)) teardown();
  vi.useRealTimers();
});

const STATE = {
  things: "ready" as const,
  talk: false,
  rest: null,
  clickThrough: false,
  listen: false,
  unified: false,
  bodies: [
    { id: "yui", label: "Yui" },
    { id: "natsume", label: "Natsume" },
  ],
  body: "yui",
  voices: [],
  voice: "",
  pace: "normal" as const,
  waiting: 0,
  lettersUnread: 0,
  attitude: null,
};
const KNOBS = {
  hysteresis_margin_px: 12,
  poll_interval_ms: 50,
  debounce_samples: 2,
  alpha_threshold: 0.1,
};

// Her 400x600 window at logical 300,517 on a 2x monitor whose work area starts under a 25pt menu bar.
const OPEN = {
  type: "open",
  id: "main#1",
  kind: "main",
  name: "Yui",
  state: STATE,
  frame: { x: 300, y: 517, width: 400, height: 600 },
  workArea: { x: 0, y: 25, width: 1440, height: 875 },
  head: 150,
  nameTop: 90,
  chest: { x: 200, y: 260 },
  hitTest: KNOBS,
};

function wired() {
  const state = { ...STATE };
  const emitted: unknown[] = [];
  const frame = vi.fn(async () => ({ x: 300, y: 517, width: 400, height: 600 }));
  const moveTo = vi.fn(async () => {});
  const setFrame = vi.fn(async () => {});
  const locomotion = {
    hold: vi.fn(),
    abortTravel: vi.fn(async () => {}),
    frame: {
      frameWindow: () => ({ frame, moveTo, setFrame }),
      listMonitors: async () => [
        {
          bounds: { x: 0, y: 0, width: 1440, height: 900 },
          workArea: { x: 0, y: 25, width: 1440, height: 875 },
          scaleFactor: 2,
        },
      ],
    },
  };
  const actions = {
    talk: vi.fn(),
    things: vi.fn(),
    rest: vi.fn(),
    stepAside: vi.fn(),
    clickThrough: vi.fn(),
    listen: vi.fn(),
    settings: vi.fn(),
    body: vi.fn<(id: string) => void | Promise<void>>(),
    voice: vi.fn(),
    pace: vi.fn(),
    threads: vi.fn(),
    letters: vi.fn(),
    unified: vi.fn(),
    reset: vi.fn(),
    turnOff: vi.fn(),
    quit: vi.fn(),
    take: vi.fn(),
    putBack: vi.fn(),
    hover: vi.fn(),
  };
  teardowns.push(
    wireCharacterMenu({
      stage,
      overlay,
      label: "main",
      kind: "main",
      name: () => "Yui",
      renderer: {
        getTapPoints: () => ({
          head: { x: 200, y: 150 },
          chest: { x: 200, y: 260 },
          hips: null,
          charHpx: 400,
        }),
        getSilhouetteBounds: () => ({ left: 120, top: 90, right: 280, bottom: 600 }),
      },
      locomotion: locomotion as unknown as Deps["locomotion"],
      hitTest: () => KNOBS,
      bridge: {
        emitCharacterMenu: (message: unknown) => void emitted.push(message),
        onCharacterMenu: () => () => {},
      } as unknown as Deps["bridge"],
      ports: { read: () => state, actions },
      subscribeRest: () => () => {},
      subscribeChoices: () => () => {},
      subscribeAttitude: () => () => {},
      subscribeThings: () => () => {},
      subscribeLetters: () => () => {},
      isTauri: () => true,
    }).dispose,
  );
  const rightClick = () => {
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    stage.dispatchEvent(event);
    return event;
  };
  return {
    locomotion,
    emitted,
    rightClick,
    writes: [moveTo, setFrame],
  };
}

it("holds her on a right-click and asks the menu window to open beside her, writing no size of hers", async () => {
  const { locomotion, emitted, rightClick, writes } = wired();

  const event = rightClick();

  expect(event.defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(emitted).toEqual([OPEN]));
  expect(locomotion.hold).toHaveBeenCalledExactlyOnceWith("menu", true, {
    onAbort: expect.any(Function),
  });
  for (const write of writes) expect(write).not.toHaveBeenCalled();
});
