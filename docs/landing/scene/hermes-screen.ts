import { $, announce, reduced, show } from "../shared/dom";
import { setPaused } from "../shared/pause";
import { handFocus } from "./focus";
import type { HermesState } from "./hermes";
import capture from "./hermes-rows.json";
import { narrow } from "./page";

/** A run of text and the number of its style; `{…}` in it is counted or filled in here. */
type Run = readonly [style: number, text: string];
type Row = readonly Run[];
interface Screen {
  rows: number;
  head: Row[];
  typing: Row[];
  idle0: Row[];
  asked: Row[];
  done: Row[];
  run: [live: Row, status: Row][];
  pause: Row;
  hint: Row[];
  answer: Row[];
  sum: Row;
  idle: Row[];
}
const { styles } = capture;
const SCREENS = {
  88: capture["88"] as unknown as Screen,
  46: capture["46"] as unknown as Screen,
};

/** Styles of the capture, by their numbers in `styles`. */
const PLAIN = 0;
const BOLD = 17;
const ANSWER_INK = 11;
const DOTS = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
const DOTS_PER_S = 10;
/** What the typing took, which the session's own seconds hold too. */
const TYPING_S = 2;
const EMOJI = /[\u{1F000}-\u{1FFFF}]/u;
const PLACE = "github.com/yw0nam/YUI";
const ANSWER = "Just a quick look. Look down.";
const FAILED = `My body did not arrive: the download stopped. Try again, or see ${PLACE}`;
const UNDRAWN = `My body cannot be drawn here: this browser has WebGL turned off. See ${PLACE}`;
const AGAIN = "try again";

const el = $("term");
const again = document.createElement("button");
again.type = "button";
again.className = "again";
again.setAttribute("aria-label", "Try again");
again.innerHTML =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 16V4.5M5 9.2l5-4.9 5 4.9"/></svg>';

el.append(again);

const cells = (text: string) => [...text].reduce((n, c) => n + (EMOJI.test(c) ? 2 : 1), 0);

/** Cuts runs at the column, as Hermes does with a command, or before the word that does not fit. */
function wrap(row: Row, cols: number, by: "column" | "word"): Row[] {
  const parts = row.flatMap(([style, text]) =>
    (by === "word" ? (text.match(/\S+\s*|\s+/g) ?? []) : [...text]).map((t): Run => [style, t]),
  );
  const out: Run[][] = [[]];
  let room = cols;
  for (const [style, text] of parts) {
    if (cells(text.trimEnd()) > room) {
      out.push([]);
      room = cols;
    }
    const line = out.at(-1)!;
    const last = line.at(-1);
    if (last?.[0] === style) line[line.length - 1] = [style, last[1] + text];
    else line.push([style, text]);
    room -= cells(text);
  }
  return out;
}

const plain = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** One cell each, whatever width the visitor's font gives a sign. */
const letters = (text: string) =>
  [...text.replace(/\u2800/g, " ")]
    .map((c) =>
      EMOJI.test(c)
        ? `<i class="w">${c}</i>`
        : /[^\x20-\x7e─│╭╮╰╯║╔╗╚╝═·…—]/.test(c)
          ? `<i class="g">${c}</i>`
          : plain(c),
    )
    .join("");

function html(row: Row, cols: number): string {
  const taken = row.reduce((n, [, text]) => n + cells(text.replace("{-}", "")), 0);
  return row
    .map(([style, text]) => {
      const full = text.replace("{-}", "─".repeat(Math.max(0, cols - taken)));
      const place = `<a href="https://${PLACE}" target="_blank" rel="noopener">${PLACE}</a>`;
      const drawn = style === ANSWER_INK ? letters(full).replace(PLACE, place) : letters(full);
      return styles[style] ? `<span style="${styles[style]}">${drawn}</span>` : drawn;
    })
    .join("");
}

/** The capture's summary, with the commands this run has come to. */
const summary = (row: Row, commands: number): Row =>
  row.map(([style, text]) => [
    style,
    text.replace(
      " · ran 3 commands",
      commands ? ` · ran ${commands} command${commands > 1 ? "s" : ""}` : "",
    ),
  ]);

/** A low page shows fewer rows, so that the type stays readable. */
const rowsFor = (screen: Screen) =>
  Math.min(screen.rows, Math.max(16, Math.floor((innerHeight - 150) / 14.3)));

interface Drawing {
  lines: string[];
  /** The first row the visitor's request stands on, and the last row of the answer. */
  read: [from: number, to: number];
  /** The row Try again stands on. */
  again: number;
}

function compose(state: HermesState, reply: string | null, cols: 46 | 88): Drawing {
  const d = SCREENS[cols];
  const high = rowsFor(d);
  const turn = state.done.reduce((sum, s) => sum + s, 0) + (state.running ?? 0);
  const count: Record<string, string> = {
    t: String(Math.floor(turn)),
    s: String(Math.floor(turn) + TYPING_S),
    d: turn.toFixed(1),
    c: new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
    "*": DOTS[Math.floor(turn * DOTS_PER_S) % DOTS.length]!,
  };
  const fill = (row: Row, own: Record<string, string> = {}): Row =>
    row.map(([style, text]) => [
      style,
      text.replace(/\{([tsdc*])\}/g, (_, k: string) => own[k] ?? count[k]!),
    ]);
  const asked = (style: number): Row[] => {
    const prompt = (state.sent ? d.asked : d.typing)[1]!;
    return wrap([...prompt, [style, state.typed]], cols, "column");
  };

  const rows: Row[] = [...d.head, []];
  if (!state.sent) {
    const from = rows.length + 1;
    const lines = asked(PLAIN);
    rows.push(d.typing[0]!, ...lines, ...d.idle0.map((row) => fill(row)));
    while (rows.length < high) rows.push([]);
    const top = rows.length - high;
    const drawn = rows.slice(top).map((row) => html(row, cols));
    drawn[from - top + lines.length - 1] += '<i class="caret"></i>';
    return { lines: drawn, read: [from - top, from - top], again: -1 };
  }

  rows.push([], [], d.asked[0]!);
  const from = rows.length;
  rows.push(...asked(BOLD), d.asked[0]!);
  const seconds = [...state.done];
  if (state.failed && state.running !== null) seconds.push(state.running);
  if (seconds.length) rows.push([]);
  seconds.forEach((s, n) => {
    rows.push(...wrap(fill(d.done[n]!, { d: s.toFixed(1) }), cols, "column"));
  });
  let to = from;
  let composer = -1;
  if (reply === null) {
    const now = state.running === null ? undefined : d.run[state.done.length];
    const [live, status] = now ?? [d.pause, d.run.at(-1)![1]];
    rows.push(fill(live), ...d.hint, fill(status));
  } else {
    rows.push([], ...d.answer, ...wrap([[ANSWER_INK, reply]], cols, "word"));
    to = rows.length - 1;
    rows.push(d.answer[0]!, []);
    if (seconds.length) rows.push(...wrap(fill(summary(d.sum, seconds.length - 1)), cols, "word"));
    composer = rows.length + 1;
    const idle = d.idle.map((row) => fill(row));
    if (state.failed) idle[1] = [idle[1]![0]!, [ANSWER_INK, AGAIN]];
    rows.push(...idle);
  }
  const top = Math.max(0, rows.length - high);
  const lines = rows.slice(top).map((row) => html(row, cols));
  if (state.failed) lines[composer - top] += '<i class="caret"></i>';
  return { lines, read: [from - top, to - top], again: state.failed ? composer - top : -1 };
}

let drawn: HermesState | null = null;
let undrawn = false;
let told: string | null = null;
const written: string[] = [];

function draw(state: HermesState): void {
  const reply = undrawn ? UNDRAWN : state.failed ? FAILED : state.answered ? ANSWER : null;
  const cols = narrow() ? 46 : 88;
  const { lines, read, again: row } = compose(state, reply, cols);
  el.style.setProperty("--cols", String(cols));
  el.style.setProperty("--rows", String(rowsFor(SCREENS[cols])));
  while (el.childElementCount <= lines.length) again.before(document.createElement("div"));
  while (el.childElementCount > lines.length + 1) again.previousElementSibling?.remove();
  written.length = Math.min(written.length, lines.length);
  for (const [n, line] of lines.entries()) {
    const div = el.children[n] as HTMLElement;
    if (written[n] !== line) div.innerHTML = written[n] = line;
    div.ariaHidden = n >= read[0] && n <= read[1] ? null : "true";
  }
  again.hidden = row < 0;
  again.style.setProperty("--row", String(Math.max(0, row)));
  if (!drawn?.sent && state.sent) announce(`To Hermes Agent: ${state.typed}`);
  if (reply !== null && reply !== told) announce(reply);
  told = reply;
  if (state.failed && !drawn?.failed) handFocus(again);
  drawn = { ...state };
}

/** Draws the terminal in this state. The dots turn with the running seconds, so they stop with them. */
export function drawHermes(state: HermesState): void {
  draw(state);
  show(el, true);
}

/** Settles when Try again is pressed. */
export function tryAgain(): Promise<void> {
  return new Promise((resolve) => {
    again.addEventListener(
      "click",
      () => {
        setPaused(false);
        resolve();
      },
      { once: true },
    );
  });
}

/** Slides the terminal out over the bottom edge; under reduced motion it fades. */
export function takeHermesDown(): Promise<void> {
  return new Promise((resolve) => {
    const gone = () => {
      el.hidden = true;
      resolve();
    };
    el.addEventListener("animationend", gone, { once: true });
    el.classList.add(reduced ? "fades" : "down");
  });
}

/** This browser cannot draw her: the agent says so, with the GitHub address. */
export function hermesUndrawn(): void {
  undrawn = true;
  if (drawn) draw({ ...drawn, running: null, answered: true });
}

addEventListener("resize", () => {
  if (drawn && !el.hidden) draw(drawn);
});
