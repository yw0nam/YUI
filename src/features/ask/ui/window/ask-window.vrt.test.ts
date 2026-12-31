/** ask-window.vrt.test.ts — the Ask window's cards in a window lower than they are, at the largest text size. */

import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../../../../styles.css";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import { setLocale } from "../../../../ui/i18n";
import { type AskWindowView, createAskWindowView } from "./ask-window-view";

const TEXT =
  "Every line of this one counts, since the card it stands on has to outgrow its window. ";

const COMMAND: AskWindowFrame = {
  type: "local_access_request",
  request_id: "ex1",
  name: "Yui",
  kind: "exec",
  folder_path: "~/Projects/bloom",
  target_path: "",
  command: "rsync -av --delete ~/Projects/bloom/dist/ deploy@staging:/srv/www/bloom/ ".repeat(6),
  why: TEXT,
};

const PLUGIN: AskWindowFrame = {
  type: "plugin_request",
  request_id: "p1",
  name: "Yui",
  kind: "add",
  expected_generation: null,
  plugin: {
    id: "weather-notes",
    description: TEXT.repeat(4),
    servers: [{ name: "weather", command: "npx -y weather-notes-mcp", was: null }],
    files: [],
    env: [],
    secrets: [{ name: "WEATHER_API_KEY", saved: false }],
    skills: [],
  },
};

const question = (id: string) => ({
  id,
  prompt: "Which one?",
  choices: ["a", "b", "c", "d", "e", "f"].map((c) => ({ id: c, label: `${c} ${TEXT}` })),
  text: true,
});

const CARDS: [string, AskWindowFrame, string[]][] = [
  ["question", { type: "ask", ask: { ask_id: "a1", questions: [question("q1")] } }, ["Send"]],
  [
    "several questions",
    { type: "ask", ask: { ask_id: "a2", questions: [question("q1"), question("q2")] } },
    ["Send"],
  ],
  [
    "Settings request",
    {
      type: "settings_request",
      request_id: "s1",
      name: "Yui",
      changes: ["a", "b", "c", "d", "e", "f"].map((path) => ({
        path,
        labelKey: "screenshot.request_label",
        from: false,
        to: true,
      })),
      why: TEXT.repeat(2),
    },
    ["Deny", "Allow"],
  ],
  ["Plugin request", PLUGIN, ["Deny", "Allow"]],
  [
    "folder request",
    {
      ...COMMAND,
      kind: "folder_read",
      folder_path: "~/Projects/bloom".repeat(16),
    } as AskWindowFrame,
    ["Deny", "Allow"],
  ],
  ["command", COMMAND, ["Deny", "Run once", "Don't ask again for this command"]],
];

let view: AskWindowView | undefined;
let reported = 0;

beforeEach(() => {
  reported = 0;
  setLocale("en");
  document.body.innerHTML = '<div id="app"></div>';
  document.documentElement.classList.add("yui-ask-page");
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
});

afterEach(() => {
  view?.dispose();
  view = undefined;
  document.documentElement.classList.remove("yui-ask-page");
  document.documentElement.style.removeProperty("--yui-text-scale");
});

async function show(frame: AskWindowFrame, height: number): Promise<void> {
  await page.viewport(458, height);
  view = createAskWindowView({
    mount: document.querySelector<HTMLElement>("#app")!,
    startDragging() {},
    answerLocalAccess() {},
  });
  view.onHeight((px) => {
    reported = px;
  });
  view.set([frame], "Yui");
  view.enter("right");
  await document.fonts.ready;
  await settled();
}

/** Two frames: the sizes are observed after layout, and what they change is drawn in the next one. */
async function settled(): Promise<void> {
  for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
}

const rect = (el: Element) => el.getBoundingClientRect();
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(".yui-ask-card button")].find(
    (b) => b.textContent === name,
  );
/** Inside a 520px window's 24px margin, and not under another element. */
const inView = (el: Element | undefined): boolean => {
  if (!el) return false;
  const { left, right, top, bottom } = rect(el);
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  return top >= 24 && bottom <= 496 && el.contains(hit);
};

it.each(CARDS)("keeps the head and the answers of a tall %s in view", async (_, frame, answers) => {
  await show(frame, 520);
  const pages = document.querySelector<HTMLElement>(".yui-ask-window__pages")!;
  const later = document.querySelector(".yui-ask-window__later")!;
  const seen = () => [later, ...answers.map(button)].map(inView);
  const top = seen();
  pages.scrollTop = pages.scrollHeight;
  const all = [true, ...answers.map(() => true)];
  expect({ tall: reported > 520, top, end: seen() }).toEqual({ tall: true, top: all, end: all });
});

it("brings a focused key field above the answers", async () => {
  await show(PLUGIN, 520);
  document.querySelector<HTMLElement>(".yui-ask-window__later")!.focus();
  const field = document.querySelector<HTMLInputElement>("input[name=WEATHER_API_KEY]")!;
  field.focus();
  await userEvent.keyboard("k");
  expect([inView(field), inView(button("Deny"))]).toEqual([true, true]);
});

it("shows a card whole in a window of the height it asks for, its icon inside the margin", async () => {
  await show(COMMAND, 520);
  await page.viewport(458, reported);
  await settled();
  const pages = document.querySelector<HTMLElement>(".yui-ask-window__pages")!;
  const icon = document.querySelector(".yui-ask-window__head [data-icon=term]");
  expect([
    pages.scrollHeight - pages.clientHeight <= 1,
    icon !== null && rect(icon).top > 0 && rect(icon).top < rect(pages).top,
  ]).toEqual([true, true]);
});
