import { $, announce, moveTo, reduced, show } from "../shared/dom";
import { clamp, typeOut, wait } from "../shared/math";
import { narrow, page } from "./page";

const BAR = 22;
/** What she does while her model loads, by the share that has arrived. */
const GETTING_READY = [
  [0, "finding her shoes"],
  [0.35, "brushing her hair"],
  [0.75, "almost at the door"],
] as const;
const NUDGE_PX = 24;

const el = $("term");
const at = { x: 0, y: 0 };
let moved = () => {};
let touched = false;

export const terminalRect = () => ({ ...at, width: el.offsetWidth, height: el.offsetHeight });
/** Where she sits: on the top edge, right of the middle. */
export const seatPoint = () => ({ x: at.x + el.offsetWidth * 0.68, y: at.y });
export const terminalTouched = () => touched;
export const onTerminalMoved = (callback: () => void) => {
  moved = callback;
};

function put(x: number, y: number) {
  const p = page();
  at.x = clamp(x, 80 - el.offsetWidth, p.width - 80);
  at.y = clamp(y, 0, p.height - 40);
  moveTo(el, at.x, at.y);
  moved();
}
export function placeTerminal() {
  const p = page();
  if (narrow()) put(16, Math.max(236, p.height * 0.3));
  else put(p.width * 0.05, clamp(p.height * 0.34, 250, p.height - el.offsetHeight - 40));
}

el.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || (e.target as Element).closest("a, button")) return;
  el.setPointerCapture(e.pointerId);
  const off = { x: at.x - e.clientX, y: at.y - e.clientY };
  const drag = (ev: PointerEvent) => {
    touched = true;
    put(ev.clientX + off.x, ev.clientY + off.y);
  };
  el.addEventListener("pointermove", drag);
  el.addEventListener("lostpointercapture", () => el.removeEventListener("pointermove", drag), {
    once: true,
  });
});
el.addEventListener("keydown", (e) => {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
    e.key
  ];
  if (!step || e.target !== el) return;
  e.preventDefault();
  touched = true;
  put(at.x + step[0] * NUDGE_PX, at.y + step[1] * NUDGE_PX);
});

/** Adds one block of text; `html` is written here, never by a visitor. */
function print(html = "") {
  const block = document.createElement("div");
  block.innerHTML = html;
  el.append(block);
  return block;
}
const prompt = (text: string) => `<u>❯</u> ${text}`;
const reply = (text: string) => `<u>☤</u> ${text}`;

let bar: HTMLElement | undefined;
let share = 0;
let drawn = 0;
function drawBar() {
  if (!bar) return;
  const cells = Math.round(drawn * BAR);
  const doing = GETTING_READY.findLast(([from]) => drawn >= from)?.[1];
  bar.innerHTML =
    `\n  <em><b>YUI</b></em>  make your agent your waifu\n` +
    `  <em>${"▰".repeat(cells)}</em><i>${"▱".repeat(BAR - cells)}</i>  ${Math.round(drawn * 100)}%` +
    `\n  <i>${drawn < 1 ? doing : "here she comes"}</i>`;
}
let following: Promise<void> | null = null;
/** Moves the bar towards what has arrived, the whole bar in 0.9 s at most. */
function followShare() {
  following ??= (async () => {
    while (drawn < share) {
      drawn = reduced ? share : Math.min(share, drawn + 0.05);
      drawBar();
      await wait(45);
    }
  })().finally(() => {
    following = null;
  });
  return following;
}

export const terminal = {
  async wake() {
    show(el, true);
    print("<i>~ $</i> <b>hermes</b>\n\n");
    const asked = print(prompt(""));
    const line = "Give yourself a body.";
    if (reduced) asked.innerHTML = prompt(line);
    else {
      await wait(350);
      await typeOut(line, 26, (part) => {
        asked.innerHTML = prompt(part);
      });
      await wait(300);
    }
    print(`\n${reply("Okay. One moment.")}`);
    bar = print();
    drawBar();
  },
  progress(next: number) {
    share = next;
    if (bar) void followShare();
  },
  async ready() {
    share = 1;
    while (drawn < 1) await followShare();
    print(`\n${reply("<b>Look down.</b>")}`);
    announce("Look down.");
    await wait(reduced ? 0 : 200);
  },
  failed() {
    const note = print(
      '\n<b>She could not load.</b>\n<i>Check your connection, or meet her on</i> <a href="https://github.com/yw0nam/YUI" target="_blank" rel="noopener">github.com/yw0nam/YUI</a>\n\n<button type="button">Try again</button>',
    );
    if (bar) bar.hidden = true;
    announce("She could not load. Check your connection and try again.");
    return new Promise<void>((resolve) => {
      note.querySelector("button")?.addEventListener("click", () => {
        note.remove();
        if (bar) bar.hidden = false;
        share = 0;
        drawn = 0;
        drawBar();
        resolve();
      });
    });
  },
};
