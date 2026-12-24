// A menu of rows laid out in WebKit: its one column whole on the screen and in its window at every step.
import { afterEach, expect, it, vi } from "vitest";
import "../../../styles.css";
import type { ScreenRect } from "../../../contract";
import type { MenuRows } from "../../../io/bridge/settings-bridge";
import { createMenuWindowSession } from "../wire/menu-window-session";

const WORK_AREA = { x: 0, y: 25, width: 1440, height: 875 };
const MID = { x: 520, y: 200, width: 400, height: 600 };
/** How far Dawn's and Hearth's Float shadows reach past a pill's edges. */
const SHADOW = { side: 32, up: 24, down: 40 };
const sessions: ReturnType<typeof createMenuWindowSession>[] = [];

afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.body.innerHTML = "";
});

const NOTE = "What was already sent can't be called back.";
const MENU: MenuRows = {
  label: "Remembering menu",
  rows: [
    {
      id: "fix",
      icon: "focus",
      label: "Couldn't reach Alibaba Cloud just now",
      value: "Check again",
      tone: "trouble",
      closes: true,
    },
    { id: "pause", icon: "pause", label: "Pause" },
    {
      id: "forget",
      icon: "bin",
      label: "Delete memories",
      choices: [
        {
          id: "hour",
          label: "Last hour",
          question: "Delete the last hour?",
          note: NOTE,
          confirm: "Delete",
        },
        {
          id: "all",
          label: "Everything",
          question: "Delete everything?",
          note: NOTE,
          confirm: "Delete",
        },
      ],
    },
    { id: "app", icon: "hide", label: "Don't remember this app", value: "Sketchbook" },
    { id: "settings", icon: "gear", label: "Settings", closes: true },
  ],
  announcement: "",
};

async function openRows(frame: ScreenRect, scale: string) {
  document.documentElement.style.setProperty("--yui-text-scale", scale);
  const mount = document.createElement("div");
  mount.className = "yui-cmenu-box";
  const still = document.createElement("style");
  still.textContent = "* { transition: none !important; }";
  document.body.append(mount, still);
  await document.fonts.load('600 13px "Pretendard JP Variable"', "Focus");
  let rect: ScreenRect = frame;
  const session = createMenuWindowSession({
    mount,
    win: {
      setFrame: async (next) => {
        rect = next;
      },
      frame: async () => rect,
      show: async () => {},
      setFocus: async () => {},
      hide: async () => {},
      clickThrough: () => ({ start() {}, stop() {} }),
    },
    emit: () => {},
  });
  sessions.push(session);
  session.receive({
    type: "open",
    id: "main#1",
    kind: "main",
    name: "Yui",
    state: MENU,
    frame,
    workArea: WORK_AREA,
    head: 29,
    nameTop: 90,
    chest: { x: 200, y: 41 },
    hitTest: {
      hysteresis_margin_px: 12,
      poll_interval_ms: 50,
      debounce_samples: 2,
      alpha_threshold: 0.1,
    },
  });
  await vi.waitFor(() => expect(mount.querySelectorAll('[data-id="pause"]')).toHaveLength(1));
  const click = (id: string) =>
    mount.querySelector<HTMLElement>(`button[data-id="${id}"], [data-act="${id}"]`)?.click();
  /** Reads the pills, the choices and the question in turn. */
  const everywhere = <T>(read: () => T[]): T[] => {
    const seen = read();
    for (const step of ["forget", "hour"]) {
      click(step);
      seen.push(...read());
    }
    return seen;
  };
  return { mount, everywhere, rect };
}

const rows = (mount: HTMLElement) => [
  ...mount.querySelectorAll<HTMLElement>(".yui-cmenu__col > *"),
];

it.each([
  ["mid-screen", "right", MID],
  ["at the left edge", "right", { ...MID, x: -160 }],
  ["at the right edge", "left", { ...MID, x: 1200 }],
  ["at the bottom edge", "right", { ...MID, y: 700 }],
] as const)("keeps every row of the column whole on the screen %s, on her %s side", async (_name, side, frame) => {
  for (const scale of ["1", "1.4"]) {
    const { mount, everywhere, rect } = await openRows(frame, scale);
    const outside = everywhere(() =>
      rows(mount)
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left < SHADOW.side ||
            r.top < SHADOW.up ||
            r.right > rect.width - SHADOW.side ||
            r.bottom > rect.height - SHADOW.down ||
            rect.x + r.left < WORK_AREA.x ||
            rect.y + r.top < WORK_AREA.y ||
            rect.x + r.right > WORK_AREA.x + WORK_AREA.width ||
            rect.y + r.bottom > WORK_AREA.y + WORK_AREA.height
          );
        })
        .map((el) => el.textContent),
    );
    const stands = mount.querySelector(".yui-cmenu__col")?.classList.contains(`is-on-${side}`);
    expect([scale, outside, stands]).toEqual([scale, [], true]);
  }
});

it.each(["1", "1.4"])("cuts no words of a row at any step (%s)", async (scale) => {
  const { mount, everywhere } = await openRows(MID, scale);
  const texts =
    ".yui-cmenu__col :is(.yui-cmenu__label, .yui-cmenu__value, .yui-cmenu__asks, .yui-cmenu__note, button)";

  const cut = everywhere(() =>
    [...mount.querySelectorAll<HTMLElement>(texts)]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent),
  );

  expect([mount.querySelectorAll(".yui-cmenu__asks").length, cut]).toEqual([1, []]);
});
