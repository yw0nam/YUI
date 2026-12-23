// The Rest column's widths measured in WebKit: a break fits the room the open asked for.
import { afterEach, expect, it, vi } from "vitest";
import "../../../styles.css";
import type { MenuState } from "../../../io/bridge/settings-bridge";
import { setLocale } from "../../../ui/i18n";
import { createCharacterMenu, type MenuActions } from "./character-menu";
import type { MenuWidths } from "./layout";

const MIN = 60_000;
const menus: ReturnType<typeof createCharacterMenu>[] = [];

afterEach(() => {
  for (const menu of menus.splice(0)) menu.dispose();
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.body.innerHTML = "";
});

async function openMenu(over: Partial<MenuState>) {
  const mount = document.createElement("div");
  mount.style.cssText = "position:absolute;left:0;top:0;width:400px;height:600px";
  document.body.append(mount);
  // The open measures its columns once, so the bundled font is in place first.
  await document.fonts.load('600 13px "Pretendard JP Variable"', "Focus 집중 集中");
  const place = vi.fn(async (_widths: MenuWidths) => ({
    fold: "none" as const,
    top: 40,
    chest: { x: 200, y: 260 },
    head: 90,
  }));
  const menu = createCharacterMenu({
    mount,
    kind: () => "main",
    name: () => "Yui",
    read: () => ({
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
    }),
    place,
    restore: async () => {},
    actions: {} as MenuActions,
    onBlur: () => () => {},
    reducedMotion: () => true,
  });
  menus.push(menu);
  await menu.open();
  const click = (id: string) => mount.querySelector<HTMLElement>(`[data-id="${id}"]`)?.click();
  const column = () => mount.querySelector<HTMLElement>(".yui-cmenu__col--right")!;
  const asked = place.mock.calls[0]![0];
  return { mount, click, column, asked, room: asked.right };
}

it.each([
  ["en", "1"],
  ["ko", "1"],
  ["en", "1.4"],
  ["ko", "1.4"],
  ["ja", "1.4"],
] as const)("fits a break in the room the open asked for (%s, %s)", async (locale, scale) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", scale);
  const { click, column, room } = await openMenu({
    focusBreak: { endsAt: Date.now() + 10 * MIN },
  });
  const whole = () =>
    [...column().querySelectorAll<HTMLElement>(".yui-cmenu__pill, .yui-cmenu__status")].every(
      (el) => el.scrollWidth <= el.clientWidth + 1,
    );

  click("rest");
  const breakFits = whole() && column().offsetWidth <= room + 8;

  expect([breakFits, whole(), column().offsetWidth <= room + 8]).toEqual([true, true, true]);
});

it("draws a list pill's chevron smaller than its icon", async () => {
  setLocale("en");
  const { mount } = await openMenu({});
  const pill = mount.querySelector('[data-id="pace"]')!;
  const width = (sel: string) => getComputedStyle(pill.querySelector(sel)!).width;
  expect([width("[data-icon]"), width(".yui-cmenu__chev")]).toEqual(["24px", "12px"]);
});
