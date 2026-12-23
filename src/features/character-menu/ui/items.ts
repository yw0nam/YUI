/** The Character menu's items for a pet window: the top level in two columns, and each list. */

import type { MenuKind, MenuState } from "../../../io/bridge/settings-bridge";
import { isNoVoice, NO_VOICE_ID } from "../../../io/voice/voices/speaker-selection";
import type { BasePace } from "../../../settings/active-hours/base-pace-settings";
import {
  type FocusChoice,
  isFocusChoice,
  isRunning,
  type RestChoice,
  type RestState,
} from "../../../settings/rest/rest-choices";
import {
  clockOf,
  FOCUS_BREAK_MIN,
  FOCUS_MIN,
  MIN_MS,
  minutesLeft,
  restChoicesAt,
} from "../../../settings/rest/rest-end";
import { t } from "../../../ui/i18n";

export type ListId = "body" | "voice" | "pace" | "more" | "rest" | "focus";

export interface MenuItem {
  id: string;
  label: string;
  /** The accessible name where it differs from the label. */
  aria?: string;
  glyph: string;
  /** A divider and a status row are not buttons, and the keyboard passes them by. */
  role:
    | "action"
    | "toggle"
    | "choice"
    | "list"
    | "back"
    | "danger"
    | "divider"
    | "status"
    | "field";
  /** A toggle's state, a choice that is the current one, or Rest running. */
  on?: boolean;
  /** Rest with no end, whose label cannot say it is on, shows the On text. */
  onText?: boolean;
  /** A choice's value in its store, or the text the goal field opens with. */
  value?: string;
  /** The running Focus's goal, drawn before the status row's label and cut to fit. */
  goal?: string;
  badge?: number;
}

const PACE_GLYPHS: Record<BasePace, string> = { low: "pace0", normal: "pace1", high: "pace2" };

const PACES: readonly [BasePace, string][] = [
  ["low", "active_hours.pace_low"],
  ["normal", "active_hours.pace_normal"],
  ["high", "active_hours.pace_high"],
];

const toggle = (id: string, key: string, on: boolean): MenuItem => ({
  id,
  label: t(key),
  glyph: id,
  role: "toggle",
  on,
});

const list = (id: ListId): MenuItem => ({
  id,
  label: t(`character_menu.${id}`),
  glyph: id,
  role: "list",
});

const choice = (
  list: ListId,
  value: string,
  label: string,
  current: string,
  glyph: string = list,
): MenuItem => ({
  id: `${list}:${value}`,
  label,
  glyph,
  role: "choice",
  on: value === current,
  value,
});

/** The most options a Body or Voice list shows; the rest wait behind its "More…". */
const LIST_CAP = 5;

/** The first options in list order, the current one in the last slot when it falls past them. */
export function capped<T extends { id: string }>(
  options: readonly T[],
  current: string,
): readonly T[] {
  const shown = options.slice(0, LIST_CAP);
  const chosen = options.find((o) => o.id === current);
  return !chosen || shown.includes(chosen) ? shown : [...shown.slice(0, -1), chosen];
}

const BACK = (): MenuItem => ({
  id: "back",
  label: t("character_menu.back"),
  aria: t("character_menu.back_aria"),
  glyph: "back",
  role: "back",
});

const moreItems = (list: "body" | "voice"): MenuItem => ({
  id: `${list}-more`,
  label: t("character_menu.more_items"),
  aria: t(`character_menu.${list}_more_aria`),
  glyph: "out",
  role: "action",
});

/** The Rest pill's label: off, the end of a Rest, a Focus's or a break's minutes left, or a quiet span's end. */
function restLabel({ rest, focusBreak }: MenuState, now: number): string {
  if (focusBreak) return t("character_menu.break_left", { n: minutesLeft(focusBreak.endsAt, now) });
  if (!rest) return t("character_menu.rest");
  if (rest.kind === "focus" && rest.endsAt !== undefined)
    return t("character_menu.focus_left", { n: minutesLeft(rest.endsAt, now) });
  const time = rest.endsAt === undefined ? undefined : clockOf(rest.endsAt);
  if (rest.kind === "quiet")
    return time ? t("character_menu.quiet_at", { time }) : t("character_menu.quiet");
  return time ? t("character_menu.rest_at", { time }) : t("character_menu.rest");
}

/** The Rest pill opens its list; a quiet span and a break keep the off look. */
function restItem(state: MenuState, now: number): MenuItem {
  const { rest } = state;
  const on = isRunning(rest);
  const label = restLabel(state, now);
  return { id: "rest", label, glyph: "rest", role: "list", on, onText: on && !rest?.endsAt };
}

const statusRow = (label: string, goal?: string): MenuItem => ({
  id: "rest-status",
  label,
  glyph: "",
  role: "status",
  ...(goal === undefined ? {} : { goal }),
});

/** The running Rest or Focus as its status row; a goal stands in for the word Focus. */
function restStatus(rest: RestState, now: number): MenuItem {
  if (rest.endsAt === undefined) return statusRow(t("status.resting"));
  if (rest.kind === "rest")
    return statusRow(t("character_menu.resting_until", { time: clockOf(rest.endsAt) }));
  const n = minutesLeft(rest.endsAt, now);
  return rest.goal === undefined
    ? statusRow(t("status.focus_left", { n }))
    : statusRow(t("character_menu.time_left", { n }), rest.goal);
}

const restChoice = (choice: RestChoice): MenuItem => ({
  id: `rest:${choice}`,
  label: t(`character_menu.rest_${choice}`),
  glyph: isFocusChoice(choice) ? "focus" : "rest",
  role: "action",
});

const END = (): MenuItem => ({
  id: "rest:end",
  label: t("character_menu.rest_end"),
  glyph: "end",
  role: "action",
});

const DIVIDER: MenuItem = { id: "rest-divider", label: "", glyph: "", role: "divider" };

/** Back, the status and End now while a Rest, a Focus or a break runs, then the choices but the running one, Focus after a divider; a break offers Focus alone. */
function restItems({ rest, focusBreak }: MenuState, now: number): MenuItem[] {
  if (focusBreak)
    return [
      BACK(),
      statusRow(t("status.break_left", { n: minutesLeft(focusBreak.endsAt, now) })),
      END(),
      DIVIDER,
      ...restChoicesAt(now).filter(isFocusChoice).map(restChoice),
    ];
  const running = isRunning(rest) ? rest : null;
  const offered = restChoicesAt(now).filter((c) => c !== running?.choice);
  return [
    BACK(),
    ...(running ? [restStatus(running, now), END()] : []),
    ...offered.filter((c) => !isFocusChoice(c)).map(restChoice),
    DIVIDER,
    ...offered.filter(isFocusChoice).map(restChoice),
  ];
}

/** The Focus a goal line starts, and the goal it opens with. */
export interface GoalLine {
  choice: FocusChoice;
  goal?: string;
}

/** Back to the Rest list, the goal field, and the start. */
function focusItems({ choice, goal }: GoalLine): MenuItem[] {
  return [
    { ...BACK(), aria: undefined },
    {
      id: "focus-goal",
      label: t("character_menu.focus_goal"),
      glyph: "",
      role: "field",
      value: goal,
    },
    {
      id: `focus:${choice}`,
      label: t("character_menu.focus_start", { n: FOCUS_MIN[choice] }),
      glyph: "start",
      role: "action",
    },
  ];
}

/**
 * Every Rest state the open measures, at an evening instant where every choice is offered:
 * ends at 08:00 and 00:00, whose digits are the widest, and a Focus and a break at their longest.
 */
export function restSamples(): {
  now: number;
  states: Pick<MenuState, "rest" | "focusBreak">[];
} {
  const evening = new Date();
  evening.setHours(20, 0, 0, 0);
  const now = evening.getTime();
  const at = (day: number, hour: number) =>
    new Date(evening.getFullYear(), evening.getMonth(), evening.getDate() + day, hour).getTime();
  return {
    now,
    states: [
      { rest: null },
      { rest: { kind: "rest", choice: "morning", startedAt: now, endsAt: at(1, 8) } },
      { rest: { kind: "rest", choice: "tonight", startedAt: now, endsAt: at(1, 0) } },
      { rest: { kind: "rest", choice: "until_off", startedAt: now } },
      { rest: { kind: "focus", choice: "focus_50", startedAt: now, endsAt: now + 50 * MIN_MS } },
      { rest: { kind: "quiet", endsAt: at(1, 8) } },
      { rest: null, focusBreak: { endsAt: now + FOCUS_BREAK_MIN.focus_50 * MIN_MS } },
    ],
  };
}

export function topItems(
  kind: MenuKind,
  state: MenuState,
  now = Date.now(),
): { right: MenuItem[]; left: MenuItem[] } {
  const right: MenuItem[] = [
    toggle("talk", "character_menu.talk", state.talk),
    restItem(state, now),
    {
      id: "step_aside",
      label: t("character_menu.step_aside"),
      aria: t("character_menu.step_aside_aria"),
      glyph: "step_aside",
      role: "action",
    },
    {
      ...toggle("click_through", "character_menu.click_through", state.clickThrough),
      aria: t("character_menu.click_through_aria"),
    },
    // Voice input runs in the main window only.
    ...(kind === "main" ? [toggle("listen", "character_menu.listen", state.listen)] : []),
    {
      id: "settings",
      label: t("character_menu.settings"),
      aria: t("character_menu.settings_aria"),
      glyph: "settings",
      role: "action",
    },
  ];
  return {
    right,
    left: [
      list("body"),
      list("voice"),
      { ...list("pace"), glyph: PACE_GLYPHS[state.pace] },
      list("more"),
    ],
  };
}

export function listItems(
  id: ListId,
  kind: MenuKind,
  state: MenuState,
  now = Date.now(),
  goalLine: GoalLine = { choice: "focus_50" },
): MenuItem[] {
  if (id === "rest") return restItems(state, now);
  if (id === "focus") return focusItems(goalLine);
  if (id === "body")
    return [
      BACK(),
      ...capped(state.bodies, state.body).map((o) => choice("body", o.id, o.label, state.body)),
      moreItems("body"),
    ];
  if (id === "voice")
    return [
      BACK(),
      ...capped(state.voices, state.voice).map((o) =>
        isNoVoice(o.id)
          ? choice("voice", NO_VOICE_ID, t("character_menu.voice_none"), state.voice, "mute")
          : choice("voice", o.id, o.label, state.voice),
      ),
      moreItems("voice"),
    ];
  if (id === "pace")
    return [
      BACK(),
      ...PACES.map(([pace, key]) =>
        choice("pace", pace, t(key), state.pace, PACE_GLYPHS[pace]),
      ),
    ];
  // The waiting count belongs to main, which owns the Threads.
  const badge = kind === "main" && state.waiting > 0 ? state.waiting : undefined;
  return [
    BACK(),
    {
      id: "threads",
      label: t("threads.title"),
      glyph: "threads",
      role: "action",
      ...(badge === undefined
        ? {}
        : { badge, aria: t("character_menu.threads_waiting", { n: badge }) }),
    },
    toggle("unified", "character_menu.unified", state.unified),
    { id: "terminal", label: t("terminal.title"), glyph: "terminal", role: "action" },
    { id: "reset", label: t("character_menu.reset"), glyph: "reset", role: "danger" },
    ...(kind === "main"
      ? [
          {
            id: "quit",
            label: t("character_menu.quit"),
            glyph: "quit",
            role: "danger",
          } as const,
        ]
      : [
          {
            id: "turn-off",
            label: t("character_menu.turn_off"),
            glyph: "off",
            role: "danger",
          } as const,
        ]),
  ];
}
