import { $, moveTo } from "../shared/dom";
import { clamp } from "../shared/math";
import { herSize, narrow, page } from "./page";

type Spot = { x: number; y: number };
export interface HerOnPage {
  /** The renderer's head point, on the page. */
  head: Spot;
  where: "standing" | "seated" | "close";
}
export interface CloseUp {
  /** The middle of her on the page. */
  x: number;
  /** The top of her hair. */
  top: number;
  /** Her whole height, feet below the page. */
  height: number;
}

const EDGE = 16;
/** The links and the corner buttons stand above this line. */
const TOP = 64;
/** At her full size, in px: hair over the head point, chin under it, half a face, her whole height. */
const HAIR = 57;
const CHIN = 24;
const CHEEK = 42;
const TALL = 415;
/** Her hair over the edge she sits on, by her whole height. */
const SEATED = 0.41;
/** Where the cloud stands in the 400 px of `#pet`: its sides, its foot, and two lines with her name over them. */
const CLOUD = { left: 50, right: 346, foot: 283, height: 124 };
/** From her feet to the wall she climbs, at her full size. */
const STAND_OFF = 60;
/** From her middle to her elbow, at her full size. */
const ELBOW = 70;
/** From her middle to the input beside her. */
const ASK_GAP = 93;
/** The Quit button's strip between her hair and the cloud. */
const PILL_ROOM = 60;
/** Her head sways this far in her idle clips; what stands around her keeps still for it. */
const SWAY = 40;
const FOLLOW_PER_S = 16;

const el = {
  ask: $("ask"),
  take: $("take"),
  pet: $("pet"),
  browser: $("browser"),
  quit: $("quit"),
};
/** Her head where it last settled: on the browser while she sits on it, else on the page. */
let seen: (Spot & { where: HerOnPage["where"] }) | null = null;
let close: CloseUp | null = null;

const scale = () => herSize().height / 600;

function browserSize() {
  const p = page();
  if (narrow()) {
    return { width: Math.min(264, p.width - 126), height: Math.min(344, p.height - 300) };
  }
  // She stands on it when she has climbed up, and her head stays on the page.
  const room = p.height * 0.969 - TALL * scale() - 12;
  // She and the card have room on its right.
  const wide = p.width - EDGE - el.take.offsetWidth - (STAND_OFF + ELBOW) * scale() - 12;
  return {
    width: clamp(Math.min(p.width * 0.528, wide), 340, 760),
    height: clamp(Math.min(p.height * 0.533, room), 230, 480),
  };
}
function sizeBrowser() {
  const { width, height } = browserSize();
  el.browser.style.width = `${width}px`;
  el.browser.style.height = `${height}px`;
}

/** Where her feet land: the browser fits on her left, and on a wide page the input on her right. */
export function arrivalX(): number {
  const p = page();
  const beforeAsk = p.width - EDGE - el.ask.offsetWidth - ASK_GAP;
  return Math.max(
    Math.min(p.width * 0.684, beforeAsk),
    browserSize().width + 12 + STAND_OFF * scale(),
  );
}
/** Puts the browser beside her: she stands at its wall. Without her measures it stands beside where she arrives. */
export function placeBrowser(herFeetX = arrivalX(), standOff = STAND_OFF * scale()): Spot {
  sizeBrowser();
  const { width, height } = browserSize();
  return {
    x: herFeetX - standOff - width,
    y: page().height - height - (narrow() ? 24 : page().height * 0.031),
  };
}

function look() {
  if (close) return { ...close, at: "close" as const };
  if (!seen) return null;
  const k = scale();
  const seated = seen.where === "seated";
  const from = seated ? el.browser.getBoundingClientRect() : { left: 0, top: 0 };
  return {
    x: from.left + seen.x,
    top: seated ? from.top - SEATED * TALL * k : seen.y - HAIR * k,
    height: TALL * k,
    at: seated ? ("seated" as const) : ("standing" as const),
  };
}
type Look = NonNullable<ReturnType<typeof look>>;

const cloudGap = (now: Look) =>
  now.at === "close" ? 0.12 * now.height : (now.at === "seated" ? 60 : 45) * scale();
/** She stands on the left of the browser. */
export function standsLeft(): boolean {
  const browser = el.browser.getBoundingClientRect();
  return (
    seen?.where === "standing" &&
    el.browser.classList.contains("on") &&
    seen.x < browser.left + browser.width / 2
  );
}
/** Her words stand on her right, or over her hair where the page or the browser takes that side. */
function beside(now: Look): boolean {
  const taken = now.at === "standing" && standsLeft();
  return !taken && now.x + cloudGap(now) + CLOUD.right + 6 <= page().width;
}
/** The side her bubble's tail leans to. */
export const cloudLean = (): "left" | "right" => {
  const now = look();
  return now && !beside(now) ? "right" : "left";
};
const quitX = (now: Look) => now.x + 0.27 * now.height;
/** Quit stands on her right, or between her hair and her words where that side has no room for it. */
export function quitOnRight(): boolean {
  const now = look();
  return !!now && !standsLeft() && quitX(now) + el.quit.offsetWidth + EDGE <= page().width;
}
const underTake = () =>
  el.take.classList.contains("on") ? el.take.getBoundingClientRect().bottom + CLOUD.height : 0;
function cloudSpot(now: Look): Spot {
  if (beside(now)) {
    const foot = {
      standing: now.top + 0.325 * now.height,
      seated: el.browser.getBoundingClientRect().top + 21,
      close: Math.max(now.top + 0.338 * now.height, underTake()),
    }[now.at];
    return { x: now.x + cloudGap(now), y: foot - CLOUD.foot };
  }
  const choosing =
    now.at === "standing" && !quitOnRight() && el.browser.querySelector(".play:enabled");
  const foot = now.top - 14 - (choosing ? PILL_ROOM : 0);
  return {
    x: clamp(now.x - 200, 8 - CLOUD.left, page().width - 8 - CLOUD.right),
    y: Math.max(TOP - 190, foot - CLOUD.foot),
  };
}

let cloud: (Spot & { to: Spot; gliding: boolean }) | null = null;
/** The bubble glides after her, and stands at its place at once when it has none yet. */
function moveCloud(to: Spot) {
  if (!cloud) {
    cloud = { ...to, to, gliding: false };
    moveTo(el.pet, to.x, to.y);
    return;
  }
  cloud.to = to;
  if (cloud.gliding || (cloud.x === to.x && cloud.y === to.y)) return;
  cloud.gliding = true;
  let last = performance.now();
  const step = (now: number) => {
    if (!cloud?.gliding) return;
    const share = 1 - Math.exp((-(now - last) / 1000) * FOLLOW_PER_S);
    last = now;
    const x = cloud.to.x - cloud.x;
    const y = cloud.to.y - cloud.y;
    const there = Math.hypot(x, y) < 0.5;
    cloud.x = there ? cloud.to.x : cloud.x + x * share;
    cloud.y = there ? cloud.to.y : cloud.y + y * share;
    cloud.gliding = !there;
    moveTo(el.pet, cloud.x, cloud.y);
    if (!there) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const placed = new Map<HTMLElement, Spot>();
function put(what: HTMLElement, spot: Spot) {
  placed.set(what, spot);
  moveTo(what, spot.x, spot.y);
}
/** What the visitor can press stays where it is while it is shown. */
const pinned = (what: HTMLElement) => what.classList.contains("on") && placed.has(what);

function putAsk(now: Look | null) {
  if (pinned(el.ask)) return;
  const p = page();
  const w = el.ask.offsetWidth;
  const h = el.ask.offsetHeight;
  if (now && beside(now) && now.x + ASK_GAP - SWAY + w + EDGE <= p.width) {
    const foot = now.top + 0.325 * now.height;
    const x = Math.min(now.x + ASK_GAP, p.width - EDGE - w);
    put(el.ask, { x, y: Math.min(foot + 27, p.height - h - EDGE) });
  } else put(el.ask, { x: (p.width - w) / 2, y: p.height - h - 20 });
}
function putQuit(now: Look | null) {
  if (now?.at !== "standing" || pinned(el.quit)) return;
  const w = el.quit.offsetWidth;
  if (quitOnRight()) put(el.quit, { x: quitX(now), y: now.top + 0.39 * now.height });
  else {
    const x = clamp(now.x - w / 2, EDGE, page().width - EDGE - w);
    put(el.quit, { x, y: now.top - 8 - el.quit.offsetHeight });
  }
}
function putTake(now: Look | null) {
  // She passes by on her way up, and the card waits where it is.
  if (pinned(el.take) && now?.at === "standing") return;
  const p = page();
  const w = el.take.offsetWidth;
  const h = el.take.offsetHeight;
  const middle = (p.width - w) / 2;
  const right = p.width - EDGE - w;
  const foot = p.height - h - EDGE;
  const spots: Spot[] = narrow()
    ? [
        { x: middle, y: TOP },
        { x: middle, y: foot },
      ]
    : [
        { x: right, y: now?.at === "seated" ? el.browser.getBoundingClientRect().top - 156 : 84 },
        { x: right, y: foot },
        { x: EDGE, y: TOP },
        { x: right, y: TOP },
      ];
  if (pinned(el.take)) spots.unshift(placed.get(el.take)!);
  const cheek = now?.at === "close" ? 0.1 * now.height : CHEEK * scale();
  const chin = now?.at === "close" ? 0.18 * now.height : (HAIR + CHIN) * scale();
  const play = el.browser.querySelector(".play:enabled")?.getBoundingClientRect();
  const offPlay = ({ x, y }: Spot) =>
    !play || x >= play.right || x + w <= play.left || y >= play.bottom || y + h <= play.top;
  const free = ({ x, y }: Spot) =>
    y >= TOP - 1 &&
    y + h <= p.height &&
    offPlay({ x, y }) &&
    (!now ||
      x + w <= now.x - cheek ||
      x >= now.x + cheek ||
      // The top of her hair may go under it, her face starts below.
      y + h <= now.top + 0.06 * now.height ||
      y >= now.top + chin);
  put(el.take, spots.find(free) ?? spots.find(offPlay) ?? spots.at(-1)!);
}

/** Puts bubble, input, card and Quit around her as she is now. Called when she has moved, on a resize and when one of them appears. */
export function layout(her: HerOnPage | null): void {
  if (!her) seen = null;
  else {
    const from = her.where === "seated" ? el.browser.getBoundingClientRect() : { left: 0, top: 0 };
    const x = her.head.x - from.left;
    const y = her.head.y - from.top;
    const sways = seen?.where === her.where && Math.hypot(x - seen.x, y - seen.y) < SWAY * scale();
    if (!sways) seen = { x, y, where: her.where };
  }
  arrange();
}
/** Puts them again around her as she was last seen. */
export function arrange(): void {
  const now = look();
  putAsk(now);
  putQuit(now);
  putTake(now);
  if (now) moveCloud(cloudSpot(now));
}

/** She has come close to the glass; null when she is back at her size. */
export function leanIn(to: CloseUp | null): void {
  close = to;
  arrange();
}
/** Where she stands when she comes close: beside the card, or below it on a narrow page. */
export function closeUp(): CloseUp {
  const p = page();
  const browser = el.browser.getBoundingClientRect();
  const height = 1.52 * p.height;
  const x = p.width - EDGE - el.take.offsetWidth - 34 - 0.108 * height;
  // Play stands free on her left.
  if (!narrow() && x - 0.108 * height > browser.left + 105) {
    return { x, top: 0.167 * p.height, height };
  }
  return { x: p.width * 0.64, top: TOP + el.take.offsetHeight + 14, height: 1.03 * p.height };
}

/** Lets everything take a new place: on a page of a new size, and again once she has hers on it. */
export function forgetPlaces(): void {
  sizeBrowser();
  placed.clear();
  cloud = null;
  seen = null;
}
addEventListener("resize", forgetPlaces);
