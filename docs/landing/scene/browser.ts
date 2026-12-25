import { easeInOut } from "../../../src/renderer/motion/yaw/body-yaw";
import { wait } from "../shared/clock";
import { $, reduced, show } from "../shared/dom";
import { setPaused } from "../shared/pause";
import { handFocus } from "./focus";
import { glide } from "./glide";
import { arrange } from "./layout";

export type PageId = "start" | "results" | "list" | "film" | "loading" | "watch" | "playing";
export type CursorSpot = "search" | "list" | "film" | "copy" | "play";

const QUERY = "feel-good public domain movie about 90 minutes";
const CURSOR_PX_PER_MS = 0.9;
const CURSOR_MS = [260, 620] as const;
/** The cursor's own press, before the button answers it. */
const PRESS_MS = 220;

const icon = (d: string, size = 16) =>
  `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** Lines of text nobody has to read, by their widths in percent. */
const lines = (...widths: number[]) => widths.map((w) => `<s style="width:${w}%"></s>`).join("");
const field = (text: string) =>
  `<div class="field" data-spot="search"><span>${text}</span>${icon('<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/>', 15)}</div>`;
const result = (title: string, ...widths: number[]) =>
  `<div class="result"><b>${title}</b>${lines(...widths)}</div>`;
const row = (title: string, year: string) => `<tr><td>${title}</td><td>${year}</td></tr>`;
const blank = (width: number) => row(lines(width), lines(60));

const FILM = "His Girl Friday";
const LIST = "List of films in the public domain in the United States";
/** Each page's tab and what it shows, drawn plain: no logo and no site's name. */
const PAGES: Record<PageId, readonly [tab: string, html: string]> = {
  start: ["search", `<div class="start">${field("")}</div>`],
  results: [
    QUERY,
    `${field(QUERY)}${result("The Ultimate List of Feel-Good 90-Minute Movies", 96, 78)}${result("The Great Movies Under 90 Minutes", 92, 64)}<div data-spot="list">${result("10 Best Movies Under 90 Minutes To Stream Right Now", 94, 70)}</div>${result("90-Minute Movies", 90, 60)}`,
  ],
  list: [
    LIST,
    `<h2>${LIST}</h2><div class="intro">${lines(98, 94, 60)}</div><table>${blank(52)}${blank(66)}${row(`<b data-spot="film">${FILM}</b>`, "1940")}${blank(44)}${blank(61)}</table>`,
  ],
  film: [
    FILM,
    `<h2>${FILM}</h2><p>1940 screwball comedy</p><dl><dt>Directed by</dt><dd>Howard Hawks</dd><dt>Starring</dt><dd>Cary Grant, Rosalind Russell</dd><dt>Running time</dt><dd><strong>92 minutes</strong></dd><dt>Watch</dt><dd><b data-spot="copy">Free copy</b></dd></dl><h3>Plot</h3><div class="plot">${lines(97, 93, 88)}Hildy and Walter end up back together.</div>`,
  ],
  loading: [
    `${FILM}, 1940`,
    `<div class="loading">${icon('<path d="M8 1.8a6.2 6.2 0 1 1-6.2 6.2"/>', 30)}</div>`,
  ],
  watch: [
    `${FILM}, 1940`,
    `<div class="player"><strong>${FILM}</strong><small>1940</small><button type="button" class="play" data-spot="play" disabled>${icon('<path d="M4.5 2.6v10.8L13.2 8z" fill="currentColor"/>')}<span>Play</span></button></div><div class="about"><h2>${FILM}, 1940</h2><dl><dt>Run time</dt><dd>1:28:12</dd><dt>Sound</dt><dd>sound</dd></dl></div>`,
  ],
  playing: [
    `${FILM}, 1940`,
    `<div class="player full"><strong>${FILM}</strong><small>1940</small><i class="run"></i></div>`,
  ],
};

const el = $("browser");
el.innerHTML = `<div class="frame"><div class="bar"><i></i><i></i><i></i><span class="tab"><b></b>${icon('<path d="m4.5 4.5 7 7m0-7-7 7"/>', 10)}</span>${icon('<path d="M8 3v10M3 8h10"/>', 14)}</div><div class="bar2">${icon('<path d="M13 8H3m4-4L3 8l4 4"/>', 15)}${icon('<path d="M3 8h10M9 4l4 4-4 4" opacity=".35"/>', 15)}${icon('<path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3"/>', 15)}<span class="address">${icon('<path d="M3 5h6M12 5h1M3 11h1M7 11h6"/><circle cx="10.5" cy="5" r="1.5"/><circle cx="5.5" cy="11" r="1.5"/>', 13)}</span></div><div class="page"></div><div class="glow fade"></div></div><div class="agent fade" aria-hidden="true"><svg viewBox="0 0 24 26"><path d="M4.6 3.2 20 11.4c1.1.6.9 2.2-.3 2.5l-6.3 1.6-3 5.9c-.6 1.1-2.2.9-2.5-.3L3 4.9c-.3-1.2.7-2.2 1.6-1.7z" stroke-width="1.7" stroke-linejoin="round"/></svg><span></span></div>`;
const part = (selector: string) => el.querySelector<HTMLElement>(selector)!;
const tab = part(".tab b");
const sheet = part(".page");
const glow = part(".glow");
const agent = part(".agent");
const tag = part(".agent span");
const evening = $("evening");

const at = { x: 0, y: 0 };
let shown = false;

/** Where the agent's cursor points in a spot: near its end, so that the words stay free. */
function target(spot: CursorSpot) {
  const box = sheet.querySelector(`[data-spot="${spot}"]`)?.getBoundingClientRect();
  if (!box) return at;
  const frame = el.getBoundingClientRect();
  const into = spot === "search" ? 0.62 : spot === "list" ? 0.4 : 0.92;
  return {
    x: box.left - frame.left + box.width * into,
    y: box.top - frame.top + box.height * (spot === "play" ? 0.34 : 0.6),
  };
}
function put(x: number, y: number) {
  Object.assign(at, { x, y });
  agent.style.translate = `${x}px ${y}px`;
}

/** Play is pressed once; a press before anyone waits for it counts too. */
const played = new Promise<void>((resolve) => {
  el.addEventListener("click", (e) => {
    if (!(e.target as Element).closest(".play")) return;
    setPaused(false);
    resolve();
  });
});

export const browser = {
  el,
  /** Opens the window on an empty search page; the keyboard may move it from here on. */
  async open(): Promise<void> {
    browser.page("start");
    show(el, true);
    await glide(300, () => {});
    handFocus(el);
  },
  page(id: PageId): void {
    const [title, html] = PAGES[id];
    const held = sheet.contains(document.activeElement);
    tab.textContent = title;
    sheet.innerHTML = html;
    show(evening, id === "playing");
    if (held) el.focus({ preventScroll: true });
  },
  /** The query as far as it is typed. */
  query(text: string): void {
    const span = sheet.querySelector(".field span");
    if (span) span.textContent = text;
  },
  /** Moves the agent's cursor, with its label; settles when it is there. On Play it presses it. Null takes it away. */
  async cursor(spot: CursorSpot | null, label = ""): Promise<void> {
    if (spot === null) {
      shown = false;
      show(agent, false);
      return;
    }
    const to = target(spot);
    tag.textContent = label;
    tag.hidden = label === "";
    if (!shown) put(to.x + 60, to.y + 70);
    shown = true;
    show(agent, true);
    if (reduced) put(to.x, to.y);
    else {
      const from = { ...at };
      const way = Math.hypot(to.x - from.x, to.y - from.y);
      const ms = Math.min(CURSOR_MS[1], Math.max(CURSOR_MS[0], way / CURSOR_PX_PER_MS));
      await glide(ms, (share) => {
        const k = easeInOut(share);
        put(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k);
      });
      agent.classList.remove("press");
      void agent.offsetWidth;
      agent.classList.add("press");
    }
    if (spot !== "play") return;
    await wait(PRESS_MS);
    sheet.querySelector<HTMLButtonElement>(".play")?.click();
  },
  /** The blue light while the agent works. */
  working(on: boolean): void {
    show(glow, on);
  },
  /** Lights Play up. */
  offerPlay(): void {
    const play = sheet.querySelector<HTMLButtonElement>(".play");
    if (!play) return;
    play.disabled = false;
    handFocus(play, el);
    arrange();
  },
  /** Settles when Play is pressed. */
  playPressed: (): Promise<void> => played,
};
