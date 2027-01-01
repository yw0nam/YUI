// A menu of rows laid out in WebKit: its one column whole on the screen and in its window at every step.
import { afterEach, expect, it, vi } from "vitest";
import "../../../styles.css";
import type { ScreenRect } from "../../../contract";
import type { MenuRows } from "../../../io/bridge/settings-bridge";
import { type Locale, setLocale, t } from "../../../ui/i18n";
import { createMenuWindowSession } from "../wire/menu-window-session";

const WORK_AREA = { x: 0, y: 25, width: 1440, height: 875 };
const MID = { x: 520, y: 200, width: 400, height: 600 };
/** How far Dawn's and Hearth's Float shadows reach past a pill's edges. */
const SHADOW = { side: 32, up: 24, down: 40 };
const sessions: ReturnType<typeof createMenuWindowSession>[] = [];

afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  document.documentElement.style.removeProperty("--yui-text-scale");
  setLocale("en");
  document.body.innerHTML = "";
});

function buildMenu(): MenuRows {
  return {
    label: t("noticing.menu_label"),
    rows: [
      {
        id: "fix",
        icon: "focus",
        label: t("noticing.trouble_unreachable", { company: "Alibaba Cloud" }),
        value: t("noticing.check_again"),
        tone: "trouble",
        closes: true,
      },
      { id: "pause", icon: "pause", label: t("noticing.pause") },
      {
        id: "picture",
        icon: "capture",
        label: t("noticing.menu_pic_label"),
        value: t("noticing.menu_pic_setup"),
        closes: true,
      },
      {
        id: "forget",
        icon: "bin",
        label: t("noticing.forget"),
        choices: [
          {
            id: "hour",
            label: t("noticing.forget_hour"),
            question: t("noticing.forget_hour_question"),
            note: t("noticing.forget_note"),
            confirm: t("noticing.delete_go"),
          },
          {
            id: "all",
            label: t("noticing.forget_all"),
            question: t("noticing.forget_all_question"),
            note: t("noticing.forget_note"),
            confirm: t("noticing.delete_go"),
          },
        ],
      },
      {
        id: "app",
        icon: "hide",
        label: t("noticing.exclude_app"),
        value: "Sketchbook",
      },
      { id: "settings", icon: "gear", label: t("character_menu.settings"), closes: true },
    ],
    announcement: "",
  };
}

async function openRows(frame: ScreenRect, scale: string, locale: Locale = "en") {
  setLocale(locale);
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
    state: buildMenu(),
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

it.each(
  (["en", "ko", "ja"] as const).flatMap((locale) => [
    [locale, "1"] as const,
    [locale, "1.4"] as const,
  ]),
)("cuts no words of a row at any step in %s (%s)", async (locale, scale) => {
  const { mount, everywhere } = await openRows(MID, scale, locale);
  const texts =
    ".yui-cmenu__col :is(.yui-cmenu__label, .yui-cmenu__value, .yui-cmenu__asks, .yui-cmenu__note, button)";

  const cut = everywhere(() =>
    [...mount.querySelectorAll<HTMLElement>(texts)]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent),
  );

  expect([mount.querySelectorAll(".yui-cmenu__asks").length, cut]).toEqual([1, []]);
});
