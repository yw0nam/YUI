/** The Character menu's items for a pet window: the top level and More in two columns, and each list. */

import type {
  MenuKind,
  MenuRow,
  MenuRowChoice,
  MenuState,
} from "../../../io/bridge/settings-bridge";
import { isNoVoice, NO_VOICE_ID } from "../../../io/voice/voices/speaker-selection";
import type { BasePace } from "../../../settings/active-hours/base-pace-settings";
import {
  isFocusChoice,
  isRunning,
  type RestChoice,
  type RestState,
} from "../../../settings/rest/rest-choices";
import {
  clockOf,
  FOCUS_BREAK_MIN,
  MIN_MS,
  minutesLeft,
  restChoicesAt,
} from "../../../settings/rest/rest-end";
import { t } from "../../../ui/i18n";

export type ListId = "body" | "voice" | "pace" | "more" | "rest";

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
    | "choices"
    | "question";
  /** A toggle's state, a choice that is the current one, or Rest running. */
  on?: boolean | "mixed";
  /** The small second line under the label: what is chosen, what is left, or On. */
  value?: string;
  /** A dot after the value marks something new; decorative, as the value says it in words. */
  dot?: boolean;
  /** Dimmed: a pick does nothing, and the keyboard still reaches it. */
  disabled?: boolean;
  /** The label is a name the user gave, which no column widens for. */
  named?: boolean;
  tone?: MenuRow["tone"];
  /** What a `choices` item offers in its place. */
  choices?: readonly MenuRowChoice[];
  /** The choice a `question` item asks about. */
  asks?: MenuRowChoice;
}

const PACES: Record<BasePace, { glyph: string; key: string }> = {
  low: { glyph: "pace0", key: "active_hours.pace_low" },
  normal: { glyph: "pace1", key: "active_hours.pace_normal" },
  high: { glyph: "pace2", key: "active_hours.pace_high" },
};

const toggle = (id: string, key: string, on: boolean): MenuItem => ({
  id,
  label: t(key),
  glyph: id,
  role: "toggle",
  on,
  // Talk's ON state is the open input itself; every other ON toggle says it.
  value: on && id !== "talk" ? t("character_menu.on") : undefined,
});

const list = (id: ListId, value?: string, glyph: string = id): MenuItem => ({
  id,
  label: t(`character_menu.${id}`),
  glyph,
  role: "list",
  value,
});

/** The current option's name; nothing while the list does not hold it. */
const nameOf = (options: MenuState["bodies"], current: string): string | undefined =>
  options.find((o) => o.id === current)?.label;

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

const settingsItem = (list: "body" | "voice"): MenuItem => ({
  id: `${list}-more`,
  label: t("character_menu.more_items"),
  aria: t(`character_menu.${list}_more_aria`),
  glyph: "out",
  role: "action",
});

/** What the Rest pill names now: Rest, a quiet span, or a running Focus or break. */
type RestName = RestState["kind"] | "break";

/** The Rest pill opens its list, its end or minutes left under it; a quiet span and a break keep the off look. */
function restItem({ rest, focusBreak }: MenuState, now: number): MenuItem {
  const name: RestName = focusBreak ? "break" : (rest?.kind ?? "rest");
  const endsAt = (focusBreak ?? rest)?.endsAt;
  const on = !focusBreak && isRunning(rest);
  const left = (): string | undefined => {
    if (endsAt === undefined) return on ? t("character_menu.on") : undefined;
    return name === "focus" || name === "break"
      ? t("character_menu.minutes_left", { n: minutesLeft(endsAt, now) })
      : t("character_menu.until", { time: clockOf(endsAt) });
  };
  return {
    id: "rest",
    label: t(`character_menu.${name}`),
    glyph: name === "quiet" ? "rest" : name,
    role: "list",
    on,
    value: left(),
  };
}

const statusRow = (label: string): MenuItem => ({
  id: "rest-status",
  label,
  glyph: "",
  role: "status",
});

/** The running Rest or Focus as its status row. */
function restStatus(rest: RestState, now: number): MenuItem {
  if (rest.endsAt === undefined) return statusRow(t("status.resting"));
  if (rest.kind === "rest")
    return statusRow(t("character_menu.resting_until", { time: clockOf(rest.endsAt) }));
  const n = minutesLeft(rest.endsAt, now);
  return statusRow(t("status.focus_left", { n }));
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

const divider = (list: ListId): MenuItem => ({
  id: `${list}-divider`,
  label: "",
  glyph: "",
  role: "divider",
});

/** Back, the status and End now while a Rest, a Focus or a break runs, then the choices but the running one, Focus after a divider; a break offers Focus alone. */
function restItems({ rest, focusBreak }: MenuState, now: number): MenuItem[] {
  if (focusBreak)
    return [
      BACK(),
      statusRow(t("status.break_left", { n: minutesLeft(focusBreak.endsAt, now) })),
      END(),
      divider("rest"),
      ...restChoicesAt(now).filter(isFocusChoice).map(restChoice),
    ];
  const running = isRunning(rest) ? rest : null;
  const offered = restChoicesAt(now).filter((c) => c !== running?.choice);
  return [
    BACK(),
    ...(running ? [restStatus(running, now), END()] : []),
    ...offered.filter((c) => !isFocusChoice(c)).map(restChoice),
    divider("rest"),
    ...offered.filter(isFocusChoice).map(restChoice),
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

/** Things to do: dimmed while a turn runs, absent while the Unified chat window shows. */
const thingsItem = (things: MenuState["things"]): MenuItem[] =>
  things === null
    ? []
    : [
        {
          id: "things",
          label: t("things.name"),
          glyph: "things",
          role: "action",
          disabled: things === "busy",
        },
      ];

export function topItems(
  kind: MenuKind,
  state: MenuState,
  now = Date.now(),
): { right: MenuItem[]; left: MenuItem[] } {
  return {
    right: [
      toggle("talk", "character_menu.talk", state.talk),
      ...thingsItem(state.things),
      // Voice input runs in the main window only.
      ...(kind === "main" ? [toggle("listen", "character_menu.listen", state.listen)] : []),
    ],
    left: [
      restItem(state, now),
      {
        id: "step_aside",
        label: t("character_menu.step_aside"),
        aria: t("character_menu.step_aside_aria"),
        glyph: "step_aside",
        role: "action",
      },
      {
        ...list("more", state.lettersUnread > 0 ? t("letters.new") : undefined),
        ...(state.lettersUnread > 0 ? { dot: true } : {}),
      },
    ],
  };
}

/** More's right column, which also stands beside the Body, Voice and Pace lists. */
export function moreRightItems(kind: MenuKind, state: MenuState): MenuItem[] {
  // The waiting count belongs to main, which owns the Threads.
  const waits = kind === "main" && state.waiting > 0;
  const unread = state.lettersUnread > 0;
  return [
    {
      id: "threads",
      label: t("threads.title"),
      glyph: "threads",
      role: "action",
      value: waits ? t("threads.waiting_count", { n: state.waiting }) : undefined,
    },
    {
      id: "letters",
      label: t("letters.title"),
      glyph: "letter",
      role: "action",
      value: unread ? t("letters.new_count", { n: state.lettersUnread }) : undefined,
      ...(unread ? { dot: true } : {}),
    },
    toggle("unified", "character_menu.unified", state.unified),
    { id: "terminal", label: t("terminal.title"), glyph: "terminal", role: "action" },
    divider("more"),
    { id: "reset", label: t("character_menu.reset"), glyph: "reset", role: "danger" },
    kind === "main"
      ? { id: "quit", label: t("character_menu.quit"), glyph: "quit", role: "danger" }
      : { id: "turn-off", label: t("character_menu.turn_off"), glyph: "off", role: "danger" },
  ];
}

/** The left column that opening `id` shows; every one starts with Back. */
export function listItems(id: ListId, state: MenuState, now = Date.now()): MenuItem[] {
  if (id === "rest") return restItems(state, now);
  if (id === "body")
    return [
      BACK(),
      ...capped(state.bodies, state.body).map((o) => ({
        ...choice("body", o.id, o.label, state.body),
        named: true,
      })),
      settingsItem("body"),
    ];
  if (id === "voice")
    return [
      BACK(),
      ...capped(state.voices, state.voice).map((o) =>
        isNoVoice(o.id)
          ? choice("voice", NO_VOICE_ID, t("character_menu.voice_none"), state.voice, "mute")
          : { ...choice("voice", o.id, o.label, state.voice), named: true },
      ),
      settingsItem("voice"),
    ];
  if (id === "pace")
    return [
      BACK(),
      ...Object.entries(PACES).map(([pace, { glyph, key }]) =>
        choice("pace", pace, t(key), state.pace, glyph),
      ),
    ];
  return [
    BACK(),
    list("body", nameOf(state.bodies, state.body)),
    list(
      "voice",
      isNoVoice(state.voice) ? t("character_menu.voice_none") : nameOf(state.voices, state.voice),
    ),
    list("pace", t(PACES[state.pace].key), PACES[state.pace].glyph),
    {
      ...toggle("click_through", "character_menu.click_through", state.clickThrough),
      aria: t("character_menu.click_through_aria"),
    },
    {
      id: "settings",
      label: t("character_menu.settings"),
      aria: t("character_menu.settings_aria"),
      glyph: "settings",
      role: "action",
    },
  ];
}
