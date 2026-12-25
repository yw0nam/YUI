import { typeOut, wait } from "../shared/clock";
import { $, announce, reduced, show } from "../shared/dom";
import { fitTerminal, terminalTouched } from "./terminal";

const BAR = 22;
/** What she does while her model loads, by the share that has arrived. */
const GETTING_READY = [
  [0, "finding her shoes"],
  [0.35, "brushing her hair"],
  [0.75, "almost at the door"],
] as const;

const el = $("term");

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
    if (!terminalTouched()) fitTerminal();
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
  undrawn() {
    print(
      '\n<b>She could not be drawn.</b>\n<i>This browser has WebGL turned off. Meet her on</i> <a href="https://github.com/yw0nam/YUI" target="_blank" rel="noopener">github.com/yw0nam/YUI</a>',
    );
    if (bar) bar.hidden = true;
    announce(
      "She could not be drawn. This browser has WebGL turned off. Meet her on github.com/yw0nam/YUI.",
    );
  },
};
