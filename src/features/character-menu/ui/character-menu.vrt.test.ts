// The Character menu laid out in WebKit: column widths, the texts they hold and the window planned around them.
import { afterEach, expect, it, vi } from "vitest";
import "../../../styles.css";
import type { ScreenRect } from "../../../contract";
import type { CharacterMenu, MenuState } from "../../../io/bridge/settings-bridge";
import { setLocale } from "../../../ui/i18n";
import { createMenuWindowSession } from "../wire/menu-window-session";

const MIN = 60_000;
const LONG = "Calm voice, low and slow, taped at dawn.";
const MID = { x: 520, y: 200, width: 400, height: 600 };
/** How far Dawn's and Hearth's Float shadows reach past a pill's edges. */
const SHADOW = { side: 32, up: 24, down: 40 };
const sessions: ReturnType<typeof createMenuWindowSession>[] = [];

afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.body.innerHTML = "";
});

/** Opens the menu of a pet window at `frame` on a 1440×900 screen; the page stands for the menu window. */
async function openMenu(over: Partial<MenuState>, frame: ScreenRect = MID) {
  const mount = document.createElement("div");
  mount.className = "yui-cmenu-box";
  // The places read are those the entrance ends at.
  const still = document.createElement("style");
  still.textContent = "* { transition: none !important; }";
  document.body.append(mount, still);
  // The open measures its columns once, so the bundled font is in place first.
  await document.fonts.load('600 13px "Pretendard JP Variable"', "Focus 집중 集中");
  let rect: ScreenRect = MID;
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
    state: {
      talk: false,
      rest: null,
      clickThrough: false,
      listen: false,
      unified: false,
      bodies: [],
      body: "",
      voices: [],
      voice: "",
      pace: "normal",
      waiting: 0,
      attitude: null,
      ...over,
    },
    frame,
    workArea: { x: 0, y: 25, width: 1440, height: 875 },
    head: 150,
    nameTop: 90,
    chest: { x: 200, y: 260 },
    hitTest: {
      hysteresis_margin_px: 12,
      poll_interval_ms: 50,
      debounce_samples: 2,
      alpha_threshold: 0.1,
    },
  } satisfies CharacterMenu);
  await vi.waitFor(() => expect(mount.querySelector('[data-id="talk"]')).not.toBeNull());
  const click = (id: string) => mount.querySelector<HTMLElement>(`[data-id="${id}"]`)?.click();
  const columns = () => [...mount.querySelectorAll<HTMLElement>(".yui-cmenu__col")];
  /** Reads the top level, each list and the confirm row in turn. */
  const everywhere = <T>(read: () => T[]): T[] => {
    const seen = read();
    for (const list of ["body", "voice", "pace", "more", "rest"]) {
      click(list);
      seen.push(...read());
      if (list === "more") {
        click("reset");
        seen.push(...read());
      }
      click("back");
    }
    return seen;
  };
  return { mount, columns, everywhere, rect };
}

const scaled = (scale: string) =>
  document.documentElement.style.setProperty("--yui-text-scale", scale);
const named = (label: string): Partial<MenuState> => ({
  bodies: [{ id: "b", label }],
  body: "b",
  voices: [{ id: "v", label }],
  voice: "v",
});

it.each([
  ["en", "1"],
  ["ko", "1"],
  ["ja", "1"],
  ["en", "1.4"],
  ["ko", "1.4"],
  ["ja", "1.4"],
] as const)("shows each of its own words whole, a running break's too (%s, %s)", async (locale, scale) => {
  setLocale(locale);
  scaled(scale);
  const { mount, everywhere } = await openMenu({
    ...named("Yui"),
    focusBreak: { endsAt: Date.now() + 10 * MIN },
    clickThrough: true,
    listen: true,
    unified: true,
    waiting: 12,
  });
  const texts = ".yui-cmenu__label, .yui-cmenu__value, .yui-cmenu__status, .yui-cmenu__cancel";

  const cut = everywhere(() =>
    [...mount.querySelectorAll<HTMLElement>(texts)]
      .filter((el) => el.scrollWidth > el.clientWidth)
      .map((el) => el.textContent),
  );

  expect([mount.querySelectorAll(".yui-cmenu__value").length, cut]).toEqual([6, []]);
});

it.each([
  ["1", MID],
  ["1.4", MID],
  // Room for the columns of short names, and none for 40 characters.
  ["1", { ...MID, x: 140 }],
] as const)("draws a 40-character body and voice in the columns of short names, one width per side (%s, %j)", async (scale, frame) => {
  setLocale("en");
  scaled(scale);
  const read = async (label: string) => {
    const { columns, everywhere, mount } = await openMenu(named(label), frame);
    const drawn = everywhere(() => columns().map((c) => `${c.offsetLeft} ${c.offsetWidth}`));
    return { drawn, voice: mount.querySelector<HTMLElement>('[data-id="voice"]')!.title };
  };

  const short = await read("Yui");
  const long = await read(LONG);

  expect(long.drawn).toEqual(short.drawn);
  // The right column and the left one, the same at the top level and in every list.
  expect(new Set(long.drawn).size).toBe(2);
  expect(long.voice).toBe(LONG);
});

it.each([
  ["mid-screen", MID, 2],
  ["at the left edge", { ...MID, x: -60 }, 1],
  ["at the right edge", { ...MID, x: 1100 }, 1],
  ["at the top edge", { ...MID, y: 25, height: 420 }, 2],
  ["at the bottom edge", { ...MID, y: 330 }, 2],
] as const)("holds every pill and her name with their shadows in the window it plans %s, at 100 and 140 percent", async (_name, frame, count) => {
  setLocale("ko");
  for (const scale of ["1", "1.4"]) {
    scaled(scale);
    const { columns, everywhere, mount, rect } = await openMenu(
      {
        ...named(LONG),
        rest: { kind: "rest", choice: "until_off", startedAt: 1 },
        attitude: "warm",
      },
      frame,
    );
    const floating = ".yui-cmenu__pill, .yui-cmenu__status, .yui-cmenu__plate";
    const outside = everywhere(() =>
      [...mount.querySelectorAll<HTMLElement>(floating)]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left < SHADOW.side ||
            r.top < SHADOW.up ||
            r.right > rect.width - SHADOW.side ||
            r.bottom > rect.height - SHADOW.down
          );
        })
        .map((el) => el.textContent),
    );
    expect([scale, columns().length, outside]).toEqual([scale, count, []]);
  }
});

it.each([
  ["left", { ...MID, x: 1100 }],
  ["right", { ...MID, x: -60 }],
] as const)("keeps a wide name plate clear of the column folded on her %s at 140 percent", async (side, frame) => {
  setLocale("en");
  scaled("1.4");

  const { columns, mount } = await openMenu({ attitude: "none" }, frame);

  const plate = mount.querySelector(".yui-cmenu__plate")!.getBoundingClientRect();
  const column = columns()[0]!.getBoundingClientRect();
  expect(plate.width).toBeGreaterThan(176);
  const gap = side === "left" ? plate.left - column.right : column.left - plate.right;
  expect(Math.round(gap)).toBe(8);
});

it("bows two columns around her and keeps a folded one straight", async () => {
  setLocale("en");
  const bow = async (frame: ScreenRect) => {
    const { columns } = await openMenu({}, frame);
    const [right] = columns();
    const lefts = [...right!.children].slice(0, 6).map((el) => el.getBoundingClientRect().left);
    return lefts.map((left) => Math.round(left - lefts[0]!));
  };

  expect([await bow(MID), await bow({ ...MID, x: -60 })]).toEqual([
    [0, 8, 14, 14, 8, 0],
    [0, 0, 0, 0, 0, 0],
  ]);
});

it("draws a list pill's chevron smaller than its icon", async () => {
  setLocale("en");
  const { mount } = await openMenu({});
  const pill = mount.querySelector('[data-id="pace"]')!;
  const width = (sel: string) => getComputedStyle(pill.querySelector(sel)!).width;
  expect([width("[data-icon]"), width(".yui-cmenu__chev")]).toEqual(["24px", "12px"]);
});
