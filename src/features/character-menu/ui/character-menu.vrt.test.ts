// The Character menu laid out in WebKit: column widths, the texts they hold and the window planned around them.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../../../styles.css";
import type { ScreenRect } from "../../../contract";
import type { CharacterMenu, MenuState } from "../../../io/bridge/settings-bridge";
import { setLocale } from "../../../ui/i18n";
import { createMenuWindowSession } from "../wire/menu-window-session";

const MIN = 60_000;
const LONG = "Calm voice, low and slow, taped at dawn.";
const WORK_AREA = { x: 0, y: 25, width: 1440, height: 875 };
const MID = { x: 520, y: 200, width: 400, height: 600 };
/** How far Dawn's and Hearth's Float shadows reach past a pill's edges. */
const SHADOW = { side: 32, up: 24, down: 40 };
const sessions: ReturnType<typeof createMenuWindowSession>[] = [];

// Noon, so the Rest list has every row: from 00:00 to 07:59 it leaves out Until tonight.
beforeEach(() => void vi.setSystemTime(new Date(2026, 5, 15, 12)));
afterEach(() => {
  vi.useRealTimers();
  for (const session of sessions.splice(0)) session.dispose();
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.body.innerHTML = "";
});

/** Opens the menu of a pet window at `frame` on a 1440×900 screen; the page stands for the menu window. */
async function openMenu(
  over: Partial<MenuState>,
  frame: ScreenRect = MID,
  workArea: ScreenRect = WORK_AREA,
) {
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
      things: "ready",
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
      lettersUnread: 0,
      attitude: null,
      ...over,
    },
    frame,
    workArea,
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
  /** Reads the top level, each list, More and its confirm row in turn. */
  const everywhere = <T>(read: () => T[]): T[] => {
    const seen = read();
    const step = (id: string): void => {
      click(id);
      seen.push(...read());
    };
    step("rest");
    click("back");
    step("more");
    step("reset");
    for (const list of ["body", "voice", "pace"]) {
      step(list);
      click("back");
    }
    click("back");
    return seen;
  };
  return { mount, click, columns, everywhere, rect };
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
  const { mount, click, everywhere } = await openMenu({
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

  const values = () => mount.querySelectorAll(".yui-cmenu__value").length;
  const top = values();
  click("more");
  expect([top, values(), cut]).toEqual([2, 6, []]);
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
    const { click, columns, everywhere, mount } = await openMenu(named(label), frame);
    const drawn = everywhere(() => columns().map((c) => `${c.offsetLeft} ${c.offsetWidth}`));
    click("more");
    return { drawn, voice: mount.querySelector<HTMLElement>('[data-id="voice"]')!.title };
  };

  const short = await read("Yui");
  const long = await read(LONG);

  expect(long.drawn).toEqual(short.drawn);
  // The right column and the left one, the same at the top level and in every list.
  expect(new Set(long.drawn).size).toBe(2);
  expect(long.voice).toBe(LONG);
});

const RESTING = {
  ...named(LONG),
  rest: { kind: "rest", choice: "until_off", startedAt: 1 },
  attitude: "warm",
} as const satisfies Partial<MenuState>;
const edges = (el: Element) => el.getBoundingClientRect();

it.each([
  ["mid-screen", MID, 2],
  ["at the left edge", { ...MID, x: -60 }, 2],
  ["at the right edge", { ...MID, x: 1100 }, 2],
  ["at the top edge", { ...MID, y: 25, height: 420 }, 2],
  ["at the bottom edge", { ...MID, y: 330 }, 2],
  ["in the bottom right corner", { ...MID, x: 1100, y: 560 }, 2],
] as const)("holds every pill and her name with their shadows in the window it plans %s, at 100 and 140 percent", async (_name, frame, count) => {
  const cases = (["en", "ko", "ja"] as const).flatMap((locale) =>
    ["1", "1.4"].map((scale) => [locale, scale] as const),
  );
  for (const [locale, scale] of cases) {
    setLocale(locale);
    scaled(scale);
    const { columns, everywhere, mount, rect } = await openMenu(RESTING, frame);
    const floating = ".yui-cmenu__pill, .yui-cmenu__status, .yui-cmenu__plate";
    const outside = everywhere(() =>
      [...mount.querySelectorAll<HTMLElement>(floating)]
        .filter((el) => {
          const r = edges(el);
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
    expect([locale, scale, columns().length, outside]).toEqual([locale, scale, count, []]);
  }
});

it.each([
  ["left", { ...MID, x: 1100 }],
  ["right", { ...MID, x: -60 }],
] as const)("stands both columns on her %s with room between them in every list, the right one next to her", async (side, frame) => {
  setLocale("ko");
  const { columns, everywhere } = await openMenu(RESTING, frame);
  const heights: number[] = [];
  expect(columns()).toHaveLength(2);

  const gaps = everywhere(() => {
    const [right, left] = columns().map((c) => [...c.children].map(edges));
    heights.push(...columns().map((c) => c.offsetHeight));
    return right!.flatMap((a) =>
      left!
        .filter((b) => a.height > 0 && b.height > 0 && a.top < b.bottom && b.top < a.bottom)
        .map((b) => (side === "left" ? a.left - b.right : b.left - a.right)),
    );
  });

  expect(Math.round(Math.min(...gaps))).toBeGreaterThanOrEqual(16);
  // The Rest list, as tall as it is mid-screen.
  expect(Math.max(...heights)).toBe(412);
});

it("slides both columns over her, whole on the screen, where a narrow screen holds them on neither side", async () => {
  setLocale("en");
  scaled("1.4");
  const narrow = { ...WORK_AREA, width: 800 };

  const { columns, everywhere, mount, rect } = await openMenu({}, { ...MID, x: 160 }, narrow);

  const xs = everywhere(() => [...mount.querySelectorAll(".yui-cmenu__pill")].map(edges));
  const left = Math.min(...xs.map((r) => rect.x + r.left));
  const right = Math.max(...xs.map((r) => rect.x + r.right));
  expect([columns().length, left >= 0, right <= 800]).toEqual([2, true, true]);
});

it("holds no more than seven rows in a column of the top level or More", async () => {
  setLocale("en");
  const { click, columns } = await openMenu({ rest: null });
  const rows = () => columns().map((column) => column.querySelectorAll(".yui-cmenu__pill").length);
  const top = rows();
  click("more");

  expect([top, rows()]).toEqual([
    [3, 3],
    [6, 6],
  ]);
});

it("keeps her name plate clear of the columns raised beside it at 140 percent, around her and at either edge", async () => {
  setLocale("en");
  scaled("1.4");
  const nearest = async (x: number) => {
    const { click, columns, mount } = await openMenu({ attitude: "none" }, { ...MID, x, y: 640 });
    click("more");
    const plate = edges(mount.querySelector(".yui-cmenu__plate")!);
    const gaps = columns()
      .flatMap((c) => [...c.children].map(edges))
      .filter((r) => r.top < plate.bottom && plate.top < r.bottom)
      .map((r) => Math.round(Math.max(r.left - plate.right, plate.left - r.right)));
    return gaps.length > 0 && Math.min(...gaps) >= 8;
  };

  expect([await nearest(520), await nearest(-60), await nearest(1100)]).toEqual([true, true, true]);
});

it("dims a disabled Things to do with muted words and a faded icon, unlike Talk above it", async () => {
  setLocale("en");
  const { mount } = await openMenu({ things: "busy" });
  const look = (id: string) => {
    const pill = mount.querySelector(`[data-id="${id}"]`)!;
    return [getComputedStyle(pill).color, getComputedStyle(pill.querySelector("svg")!).opacity];
  };
  const probe = mount.appendChild(document.createElement("i"));
  probe.style.color = "var(--yui-text-mute)";

  expect(look("things")).toEqual([getComputedStyle(probe).color, "0.4"]);
  expect(look("talk")[1]).toBe("1");
});

it("bows both columns away from her, around her and on either side", async () => {
  setLocale("en");
  /** Each column's bow at the top level, then in More. */
  const bows = async (frame: ScreenRect) => {
    const { click, columns } = await openMenu({}, frame);
    const read = () =>
      columns().map((column) => {
        const lefts = [...column.children].map((el) => edges(el).left);
        return lefts.map((x) => Math.round(x - lefts[0]!));
      });
    const top = read();
    click("more");
    return [...top, ...read()];
  };
  const toRight = [0, 8, 14, 14, 8, 0];
  const toLeft = [0, -8, -14, -14, -8, 0];
  /** More's right column holds a seventh row, the separator included, which leans 18px in against the first's 10px. */
  const toRight7 = [...toRight, -8];
  const toLeft7 = [...toLeft, 8];

  expect([
    await bows(MID),
    await bows({ ...MID, x: -60 }),
    await bows({ ...MID, x: 1100 }),
  ]).toEqual([
    [toRight.slice(0, 3), toLeft.slice(0, 3), toRight7, toLeft],
    [toRight.slice(0, 3), toRight.slice(0, 3), toRight7, toRight],
    [toLeft.slice(0, 3), toLeft.slice(0, 3), toLeft7, toLeft],
  ]);
});

it("draws a list pill's chevron smaller than its icon", async () => {
  setLocale("en");
  const { mount, click } = await openMenu({});
  click("more");
  const pill = mount.querySelector('[data-id="pace"]')!;
  const width = (sel: string) => getComputedStyle(pill.querySelector(sel)!).width;
  expect([width("[data-icon]"), width(".yui-cmenu__chev")]).toEqual(["24px", "12px"]);
});
