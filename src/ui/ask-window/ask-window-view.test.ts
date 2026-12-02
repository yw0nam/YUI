// @vitest-environment jsdom
/** ask-window-view.test.ts — the Ask window as the user pages, answers and leaves its cards. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AskFrame } from "../../io/chat/push/push-frames";
import type { PluginRequestFrame } from "../../io/chat/tools/plugins/plugin-request-frame";
import type { AskSlotFrame } from "../../io/chat/tools/run/settings-request-frame";
import { setLocale } from "../i18n";
import { createAskWindowView } from "./ask-window-view";

const PLUGIN: PluginRequestFrame = {
  type: "plugin_request",
  request_id: "r1",
  name: "유이",
  kind: "add",
  expected_generation: null,
  expires_at: 60_000,
  plugin: {
    id: "notes-files",
    description: "메모 폴더를 읽어요",
    servers: [{ name: "notes", command: "npx notes", was: null }],
    files: [],
    env: [],
    secrets: [],
    skills: [],
  },
};

const ASK: AskFrame = {
  type: "ask",
  ask: {
    ask_id: "a1",
    prompt: "회의록을 어디에 저장할까요?",
    choices: [{ id: "notes", label: "노트 폴더" }],
    text: true,
  },
  expires_at: 300_000,
};

const PLUGIN_TITLE = "유이이(가) 플러그인을 추가하려고 해요";

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("ko");
  document.body.innerHTML = "";
});
afterEach(() => vi.useRealTimers());

function build(frames: AskSlotFrame[]) {
  const mount = document.createElement("div");
  document.body.append(mount);
  const view = createAskWindowView({ mount });
  const answers = vi.fn(() => true);
  const later = vi.fn();
  const dismissed = vi.fn();
  view.onAnswer(answers);
  view.onLater(later);
  view.onDismiss(dismissed);
  if (frames.length) view.set(frames, "유이");
  const root = () => mount.querySelector<HTMLElement>(".yui-ask-window")!;
  const head = () => mount.querySelector<HTMLElement>(".yui-ask-window__head");
  const page = () => mount.querySelector<HTMLElement>(".yui-ask-window__page:not([hidden])");
  const pager = () => mount.querySelector<HTMLElement>(".yui-ask-window__pager");
  const arrow = (go: "prev" | "next") =>
    mount.querySelector<HTMLButtonElement>(`.yui-ask-window__arrow[data-go="${go}"]`);
  const button = (label: string) =>
    [...(page()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
      (b) => b.textContent === label,
    );
  return {
    mount,
    view,
    answers,
    later,
    dismissed,
    root,
    page,
    arrow,
    button,
    entered: () => root().classList.contains("is-entered"),
    /** The pager's count, or null while it hides. */
    count: () =>
      pager()?.hidden === false
        ? (mount.querySelector(".yui-ask-window__count")?.textContent ?? "")
        : null,
    /** The shown card's title in the head: a request's title or an Ask's prompt. */
    title: () => head()?.querySelector(".yui-ask-window__title:not([hidden])")?.textContent ?? null,
    /** The shown card's time left on the head's time row. */
    time: () =>
      head()?.querySelector(".yui-ask-window__time-row :not([hidden]) > [role=timer]")
        ?.textContent ?? null,
    key: (key: string, target: Element = document.body) =>
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
  };
}

it("heads the shown card with its title and its time left beside 1/2, pages with the arrows and the arrow keys, and keeps a typed draft", () => {
  const w = build([PLUGIN, ASK]);
  expect([w.count(), w.title(), w.time()]).toEqual(["1/2", PLUGIN_TITLE, "1:00 남음"]);

  w.arrow("next")?.click();
  expect([w.count(), w.title(), w.time()]).toEqual([
    "2/2",
    "회의록을 어디에 저장할까요?",
    "5:00 남음",
  ]);
  const field = w.page()?.querySelector("textarea");
  if (field) field.value = "바탕화면";
  field?.dispatchEvent(new Event("input", { bubbles: true }));

  w.key("ArrowLeft");
  expect(w.count()).toBe("1/2");
  w.key("ArrowRight");
  expect([w.count(), w.page()?.querySelector("textarea")?.value]).toEqual(["2/2", "바탕화면"]);
  w.view.dispose();
});

it("sends the answer of page 2, then shows the page left and hides the counter", () => {
  const w = build([PLUGIN, ASK]);
  w.arrow("next")?.click();
  w.button("1노트 폴더")?.click();
  w.button("노트 폴더")?.click();
  expect(w.answers).toHaveBeenCalledWith({ ask_id: "a1", choice: "notes" });

  w.view.set([PLUGIN], "유이");
  expect([w.count(), w.title()]).toEqual([null, PLUGIN_TITLE]);
  w.view.dispose();
});

it("picks a choice with its number key and sends with Enter from anywhere in the window, but not from the text field", () => {
  const w = build([ASK]);
  w.key("1", w.page()?.querySelector("textarea") ?? document.body);
  expect(w.page()?.querySelector('[aria-pressed="true"]') ?? null).toBeNull();
  w.key("1");
  w.key("Enter");
  expect(w.answers).toHaveBeenCalledExactlyOnceWith({ ask_id: "a1", choice: "notes" });
  w.view.dispose();
});

it.each([
  [
    "나중에",
    (w: ReturnType<typeof build>) =>
      w.mount.querySelector<HTMLButtonElement>(".yui-ask-window__later")?.click(),
  ],
  ["Escape", (w: ReturnType<typeof build>) => w.key("Escape")],
])("calls onLater on %s, and the page drops its entrance at once", (_, act) => {
  const w = build([ASK]);
  w.view.enter("right");
  const entered = w.entered();
  act(w);
  expect([entered, w.later.mock.calls.length, w.entered()]).toEqual([true, 1, false]);
  w.view.dispose();
});

it.each([
  ["닫기", (w: ReturnType<typeof build>) => w.button("닫기")?.click()],
  ["Escape", (w: ReturnType<typeof build>) => w.key("Escape")],
])("heads a failed Plugin page's reason with its failure, and %s dismisses it", (_, act) => {
  const w = build([
    { ...PLUGIN, phase: "failed", reason: "spawn npx ENOENT", expires_at: undefined },
  ]);
  expect([
    w.page()?.querySelector(".yui-plugin-card__failed-title")?.textContent,
    w.page()?.querySelector(".yui-plugin-card__failed")?.textContent,
  ]).toEqual(["플러그인을 시작하지 못했어요", "spawn npx ENOENT"]);
  act(w);
  expect(w.dismissed.mock.calls).toEqual([["r1"]]);
  w.view.dispose();
});

it.each([
  ["a done", "done", "notes-files를 추가했어요"],
  ["an expired", "expired", "시간이 지나 추가하지 않았어요"],
] as const)("shows %s Plugin page's line", (_, phase, line) => {
  const w = build([{ ...PLUGIN, phase, expires_at: undefined }]);
  expect(w.page()?.querySelector("[role=status]")?.textContent).toBe(line);
  w.view.dispose();
});

it("puts a Danger dot and its name on the arrow toward a page under 10 s from its deadline", () => {
  const w = build([ASK, { ...PLUGIN, expires_at: 15_000 }]);
  const arrows = () =>
    [w.arrow("prev"), w.arrow("next")].map((a) => [
      a?.classList.contains("is-alert"),
      a?.getAttribute("aria-label"),
    ]);
  expect(arrows()).toEqual([
    [false, "이전 요청"],
    [false, "다음 요청"],
  ]);
  vi.advanceTimersByTime(5_001);
  expect(arrows()).toEqual([
    [false, "이전 요청"],
    [true, "다음 요청, 시간이 얼마 안 남았어요"],
  ]);
  w.view.dispose();
});

it("hands focus to the other arrow when paging disables the focused one, and announces the count", () => {
  const w = build([PLUGIN, ASK]);
  w.arrow("next")?.focus();
  w.arrow("next")?.click();
  expect([
    document.activeElement === w.arrow("prev"),
    w.mount.querySelector(".yui-ask-window__count")?.getAttribute("aria-live"),
  ]).toEqual([true, "polite"]);
  w.view.dispose();
});

it("gives each paged Ask its own ids", () => {
  const w = build([ASK, { ...ASK, ask: { ...ASK.ask, ask_id: "a2" } }]);
  const ids = [...w.mount.querySelectorAll("[id]")].map((el) => el.id);
  expect([ids.length > 0, ids.filter((id, i) => ids.indexOf(id) !== i)]).toEqual([true, []]);
  w.view.dispose();
});

it("stays hidden until its first cards, grows in from the side facing her, and shrinks out over its last card", () => {
  const w = build([]);
  const hiddenAtFirst = w.root().hidden;
  w.view.set([ASK], "유이");
  const before = [w.root().hidden, w.entered()];
  w.view.enter("left");
  const entered = [w.entered(), w.root().dataset.side];
  w.view.set([], "유이");
  expect({ hiddenAtFirst, before, entered, left: [w.entered(), w.title()] }).toEqual({
    hiddenAtFirst: true,
    before: [false, false],
    entered: [true, "left"],
    left: [false, "회의록을 어디에 저장할까요?"],
  });
  w.view.dispose();
});
