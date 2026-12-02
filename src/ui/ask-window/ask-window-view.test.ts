// @vitest-environment jsdom
/** ask-window-view.test.ts — the Ask window as the user pages and answers its cards. */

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
  view.set(frames, "유이");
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
    page,
    arrow,
    button,
    /** The pager's count, or null while it hides. */
    count: () =>
      pager()?.hidden === false
        ? (mount.querySelector(".yui-ask-window__count")?.textContent ?? "")
        : null,
    /** The shown page's title: a request's title or an Ask's prompt. */
    title: () =>
      page()?.querySelector(".yui-settings-card__title, .yui-answer__prompt")?.textContent ?? null,
    key: (key: string) =>
      mount.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })),
  };
}

it("shows 1/2, pages with the arrows and the arrow keys, and keeps a typed draft across pages", () => {
  const w = build([PLUGIN, ASK]);
  expect([w.count(), w.title()]).toEqual(["1/2", "유이이(가) 플러그인을 추가하려고 해요"]);

  w.arrow("next")?.click();
  expect([w.count(), w.title()]).toEqual(["2/2", "회의록을 어디에 저장할까요?"]);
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
  expect([w.count(), w.title()]).toEqual([null, "유이이(가) 플러그인을 추가하려고 해요"]);
  w.view.dispose();
});

it.each([
  [
    "나중에",
    (w: ReturnType<typeof build>) =>
      w.mount.querySelector<HTMLButtonElement>(".yui-ask-window__later")?.click(),
  ],
  ["Escape", (w: ReturnType<typeof build>) => w.key("Escape")],
])("calls onLater on %s", (_, act) => {
  const w = build([ASK]);
  act(w);
  expect(w.later).toHaveBeenCalledTimes(1);
  w.view.dispose();
});

it("shows a failed Plugin page's reason, and 닫기 dismisses it", () => {
  const w = build([
    { ...PLUGIN, phase: "failed", reason: "spawn npx ENOENT", expires_at: undefined },
  ]);
  expect(w.page()?.querySelector(".yui-plugin-card__failed")?.textContent).toBe("spawn npx ENOENT");
  w.button("닫기")?.click();
  expect(w.dismissed).toHaveBeenCalledWith("r1");
  w.view.dispose();
});

it.each([
  ["done", "notes-files를 추가했어요"],
  ["expired", "시간이 지나 추가하지 않았어요"],
] as const)("shows a %s Plugin page's line", (phase, line) => {
  const w = build([{ ...PLUGIN, phase, expires_at: undefined }]);
  expect(w.page()?.querySelector("[role=status]")?.textContent).toBe(line);
  w.view.dispose();
});

it("puts a Danger dot on the arrow toward a page under 10 s from its deadline", () => {
  const w = build([ASK, { ...PLUGIN, expires_at: 15_000 }]);
  expect([w.arrow("prev"), w.arrow("next")].map((a) => a?.classList.contains("is-alert"))).toEqual([
    false,
    false,
  ]);
  vi.advanceTimersByTime(5_001);
  expect([w.arrow("prev"), w.arrow("next")].map((a) => a?.classList.contains("is-alert"))).toEqual([
    false,
    true,
  ]);
  w.view.dispose();
});
