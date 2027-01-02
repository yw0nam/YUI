// @vitest-environment jsdom
/** ask-window-view.test.tsx — the Ask window as the user pages, answers and leaves its cards. */

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PluginRequestFrame } from "../../../../io/chat/tools/run/plugin-request-frame";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import { setLocale } from "../../../../ui/i18n";
import {
  type AskWindowHarness,
  buildAskWindow,
  disposeAskWindows,
} from "./ask-window-test-helpers";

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
    questions: [
      {
        id: "q1",
        prompt: "회의록을 어디에 저장할까요?",
        choices: [{ id: "notes", label: "노트 폴더" }],
        text: true,
      },
    ],
  },
  expires_at: 300_000,
};

const MULTI_ASK: AskFrame = {
  type: "ask",
  ask: {
    ask_id: "m1",
    questions: [
      {
        id: "q1",
        prompt: "어디에 배포할까요?",
        choices: [
          { id: "staging", label: "스테이징" },
          { id: "prod", label: "프로덕션" },
        ],
        text: false,
      },
      {
        id: "q2",
        prompt: "메모를 남길까요?",
        choices: [{ id: "ok", label: "좋아요" }],
        text: true,
      },
    ],
  },
  expires_at: 300_000,
};

const PLUGIN_TITLE = "유이가 플러그인을 추가하려고 해요";

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("ko");
});
afterEach(() => {
  disposeAskWindows();
  vi.useRealTimers();
});

const build = (frames: AskWindowFrame[]) => buildAskWindow(frames, { name: "유이" });
const time = (w: AskWindowHarness) => w.timer()?.textContent ?? null;
const PREV = /^이전 요청/;
const NEXT = /^다음 요청/;

it("heads the shown card with its title and its time left beside 1/2, pages with the arrows and the arrow keys, and keeps a typed draft", () => {
  const w = build([PLUGIN, ASK]);
  expect([w.count(), w.prompt(), time(w)]).toEqual(["1/2", PLUGIN_TITLE, "1:00 남음"]);

  w.click(w.button(NEXT));
  expect([w.count(), w.prompt(), time(w)]).toEqual([
    "2/2",
    "회의록을 어디에 저장할까요?",
    "5:00 남음",
  ]);
  w.type("바탕화면");

  w.key("ArrowLeft");
  expect(w.count()).toBe("1/2");
  w.key("ArrowRight");
  expect([w.count(), w.field()?.value]).toEqual(["2/2", "바탕화면"]);
});

it("drags the window from a press on the head's title, but not from 나중에 or a pager arrow", () => {
  const w = build([PLUGIN, ASK]);
  const press = (target: Element | null) => {
    expect(target).not.toBeNull();
    fireEvent.mouseDown(target!, { button: 0, bubbles: true });
  };
  press(w.title());
  expect(w.startDragging).toHaveBeenCalledTimes(1);
  press(w.button("나중에"));
  press(w.button(NEXT));
  expect(w.startDragging).toHaveBeenCalledTimes(1);
});

it("sends the answer of page 2, then shows the page left and hides the counter", () => {
  const w = build([PLUGIN, ASK]);
  w.click(w.button(NEXT));
  w.choose("노트 폴더");
  expect(w.answers).toHaveBeenCalledWith({ ask_id: "a1", answers: { q1: { choice: "notes" } } });

  w.set([PLUGIN]);
  expect([w.count(), w.prompt()]).toEqual([null, PLUGIN_TITLE]);
});

it("picks a choice with its number key and sends with Enter from anywhere in the window, but not from the text field", () => {
  const w = build([ASK]);
  w.key("1", w.field() ?? document.body);
  expect(w.choices().map((choice) => choice.getAttribute("aria-pressed"))).toEqual(["false"]);
  w.key("1");
  w.key("Enter");
  expect(w.answers).toHaveBeenCalledExactlyOnceWith({
    ask_id: "a1",
    answers: { q1: { choice: "notes" } },
  });
});

it("sends the pick of a number key on an Enter pressed before the next render", () => {
  const w = build([ASK]);
  act(() => {
    fireEvent.keyDown(document.body, { key: "1" });
    fireEvent.keyDown(document.body, { key: "Enter" });
  });
  expect(w.answers.mock.calls).toEqual([[{ ask_id: "a1", answers: { q1: { choice: "notes" } } }]]);
});

it("takes no key from the page once disposed", () => {
  const w = build([ASK]);
  w.dispose();
  w.key("Escape");
  expect(w.later.mock.calls).toEqual([]);
});

it.each([
  ["나중에", (w: AskWindowHarness) => w.click(w.button("나중에"))],
  ["Escape", (w: AskWindowHarness) => w.key("Escape")],
])("calls onLater on %s, and the page drops its entrance at once", (_, act) => {
  const w = build([ASK]);
  w.enter("right");
  const entered = w.entered();
  act(w);
  expect([entered, w.later.mock.calls.length, w.entered()]).toEqual([true, 1, false]);
});

it.each([
  ["닫기", (w: AskWindowHarness) => w.click(w.button("닫기"))],
  ["Escape", (w: AskWindowHarness) => w.key("Escape")],
])("heads a failed Plugin page's reason with its failure, and %s dismisses it", (_, act) => {
  const w = build([
    { ...PLUGIN, phase: "failed", reason: "spawn npx ENOENT", expires_at: undefined },
  ]);
  expect([
    w.screen.queryByText("플러그인을 시작하지 못했어요") !== null,
    w.screen.getByRole("alert").textContent,
  ]).toEqual([true, "spawn npx ENOENT"]);
  act(w);
  expect(w.dismissed.mock.calls).toEqual([["r1"]]);
});

it.each([
  ["a done", "done", "추가했어요: notes-files"],
  ["an expired", "expired", "시간이 지나 추가하지 않았어요"],
] as const)("shows %s Plugin page's line in a new line after the busy one, so it fades in", (_, phase, line) => {
  const w = build([{ ...PLUGIN, phase: "busy", expires_at: undefined }]);
  const busy = w.screen.getByRole("status");
  w.set([{ ...PLUGIN, phase, expires_at: undefined }]);
  const shown = w.screen.getByRole("status");
  expect([shown.textContent, shown === busy]).toEqual([line, false]);
});

it("puts a Danger dot and its name on the arrow toward a page under 10 s from its deadline", () => {
  const w = build([ASK, { ...PLUGIN, expires_at: 15_000 }]);
  const arrows = () =>
    [w.button(PREV), w.button(NEXT)].map((a) => [
      a?.classList.contains("is-alert"),
      a?.getAttribute("aria-label"),
    ]);
  expect(arrows()).toEqual([
    [false, "이전 요청"],
    [false, "다음 요청"],
  ]);
  w.advance(5_001);
  expect(arrows()).toEqual([
    [false, "이전 요청"],
    [true, "다음 요청, 시간이 얼마 안 남았어요"],
  ]);
});

it("hands focus to the other arrow when paging disables the focused one, and announces the count", () => {
  const w = build([PLUGIN, ASK]);
  w.button(NEXT)?.focus();
  w.click(w.button(NEXT));
  expect([
    document.activeElement === w.button(PREV),
    w.screen.getByText("2/2").getAttribute("aria-live"),
  ]).toEqual([true, "polite"]);
});

it("gives each paged Ask its own ids", () => {
  const w = build([ASK, { ...ASK, ask: { ...ASK.ask, ask_id: "a2" } }]);
  const ids = [...w.mount.querySelectorAll("[id]")].map((el) => el.id);
  expect([ids.length > 0, ids.filter((id, i) => ids.indexOf(id) !== i)]).toEqual([true, []]);
});

it("stays hidden until its first cards, grows in from the side facing her, and shrinks out over its last card", () => {
  const w = build([]);
  const hiddenAtFirst = w.screen.queryByRole("dialog") === null;
  w.set([ASK]);
  const before = [w.screen.queryByRole("dialog") === null, w.entered()];
  w.enter("left");
  const entered = [w.entered(), w.root().dataset.side];
  w.set([]);
  expect({ hiddenAtFirst, before, entered, left: [w.entered(), w.title()?.textContent] }).toEqual({
    hiddenAtFirst: true,
    before: [false, false],
    entered: [true, "left"],
    left: [false, "회의록을 어디에 저장할까요?"],
  });
});

it("reports the fallback's full height when the first card fails to render", async () => {
  class InitialResizeObserver {
    readonly report: () => void;

    constructor(report: () => void) {
      this.report = report;
    }

    observe(): void {
      queueMicrotask(this.report);
    }

    unobserve(): void {}
    disconnect(): void {}
  }
  vi.stubGlobal("ResizeObserver", InitialResizeObserver);
  const layout = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(111);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    let w!: AskWindowHarness;
    await act(async () => {
      w = build([]);
      w.mount.style.padding = "24.25px 0";
      Object.defineProperty(w.mount, "offsetHeight", { value: 1 });
    });
    const heights: number[] = [];
    w.view.onHeight((px) => heights.push(px));

    await act(async () => {
      w.view.set(
        [
          {
            ...ASK,
            ask: {
              ...ASK.ask,
              questions: [
                {
                  ...ASK.ask.questions[0]!,
                  get prompt(): string {
                    throw new Error("Ask render failed");
                  },
                },
              ],
            },
          },
        ],
        "유이",
      );
    });

    expect({ fallback: w.screen.getByRole("alert").textContent, heights }).toEqual({
      fallback: expect.stringContaining("요청 창을 불러오지 못했어요"),
      heights: [160],
    });
  } finally {
    errors.mockRestore();
    layout.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("supports dual paging between cards and questions while keeping hidden on inactive titles", () => {
  const w = build([MULTI_ASK, PLUGIN]);
  const titles = () => [
    ...w.mount.querySelectorAll<HTMLElement>(".yui-ask-window__head .yui-ask-window__title"),
  ];
  expect(w.count()).toBe("1/2");
  expect(w.prompt()).toBe("질문");
  expect(titles().map((el) => el.hidden)).toEqual([false, true]);
  expect(w.screen.getByText("질문 1/2").textContent).toBe("질문 1/2");

  w.click(w.button("질문 2"));
  expect(w.screen.getByText("질문 2/2").textContent).toBe("질문 2/2");

  w.click(w.button(NEXT));
  expect(w.count()).toBe("2/2");
  expect(w.prompt()).toBe(PLUGIN_TITLE);
  expect(titles().map((el) => el.hidden)).toEqual([true, false]);
});

it("routes digits, clamped arrows, guarded Enter and Escape on a multi-question Ask", () => {
  const w = build([MULTI_ASK, PLUGIN]);

  // ArrowLeft at Q1 clamps at Q1 and does not page to PLUGIN card
  w.key("ArrowLeft");
  expect([w.count(), w.screen.getByText("질문 1/2").textContent]).toEqual(["1/2", "질문 1/2"]);

  // Digit 2 picks on Q1
  w.key("2");
  expect(w.choices().map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "true"]);

  // Enter when Q2 is still unanswered does nothing
  w.key("Enter");
  expect(w.answers).not.toHaveBeenCalled();

  // ArrowRight moves to Q2, and another ArrowRight clamps at Q2 (stays on card 1/2)
  w.key("ArrowRight");
  w.key("ArrowRight");
  expect([w.count(), w.screen.getByText("질문 2/2").textContent]).toEqual(["1/2", "질문 2/2"]);

  // Enter inside textarea when Q2 is empty does nothing
  w.key("Enter", w.field()!);
  expect(w.answers).not.toHaveBeenCalled();

  // Type into Q2 and press Enter in textarea -> sends batch Answer
  w.type("완료");
  w.key("Enter", w.field()!);
  expect(w.answers).toHaveBeenCalledExactlyOnceWith({
    ask_id: "m1",
    answers: {
      q1: { choice: "prod" },
      q2: { text: "완료" },
    },
  });

  // Escape calls later
  w.key("Escape");
  expect(w.later).toHaveBeenCalledTimes(1);
});

it("submits one batch Answer when window-level Enter is pressed after all questions are answered", () => {
  const w = build([MULTI_ASK]);

  w.key("1");
  w.key("ArrowRight");
  w.key("1");
  w.key("Enter");

  expect(w.answers).toHaveBeenCalledExactlyOnceWith({
    ask_id: "m1",
    answers: {
      q1: { choice: "staging" },
      q2: { choice: "ok" },
    },
  });
});

it("renders a local access card through the Ask window facade, answers Rust directly, and hides Later when expired", () => {
  setLocale("en");
  const localFrame: AskWindowFrame = {
    type: "local_access_request",
    request_id: "la1",
    name: "Yui",
    kind: "folder_read",
    folder_path: "~/Desktop/docs",
    target_path: "~/Desktop/docs/notes.md",
    why: "Checking notes.",
    expires_at: 60_000,
  };
  const w = build([localFrame]);

  expect(w.prompt()).toBe("Yui wants to read files");
  expect(w.button("Later")?.hidden).toBe(false);
  const allowBtn = w.button("Allow");
  expect(allowBtn).not.toBeNull();
  w.click(allowBtn);

  expect(w.localAccessAnswers).toHaveBeenCalledExactlyOnceWith("la1", "allow");
  expect(w.answers).not.toHaveBeenCalled();

  w.set([{ ...localFrame, phase: "expired", expires_at: undefined }]);
  expect(w.screen.getByRole("status").textContent).toBe("Time ran out, so access was not granted");
  expect(w.button("Later")).toBeNull();
  expect(w.timer()).toBeNull();
});

it("focuses the active head title when an exec request becomes current and routes Run once and Escape", () => {
  setLocale("en");
  const execFrame: AskWindowFrame = {
    type: "local_access_request",
    request_id: "ex1",
    name: "Yui",
    kind: "exec",
    folder_path: "~/Desktop/app",
    target_path: "",
    command: "pnpm vitest run --project unit",
    why: "Run unit tests.",
    expires_at: 60_000,
  };
  const w = build([execFrame]);

  expect(w.prompt()).toBe("Yui wants to run a command");
  expect(document.activeElement).toBe(w.title());

  w.key("Escape");
  expect(w.later).toHaveBeenCalledTimes(1);

  const runOnce = w.button("Run once");
  expect(runOnce).not.toBeNull();
  w.click(runOnce);
  expect(w.localAccessAnswers).toHaveBeenCalledExactlyOnceWith("ex1", "once");
});

it("ignores a double-click's second click on an answer drawn where the first one was", async () => {
  setLocale("en");
  const exec = (id: string): AskWindowFrame => ({
    type: "local_access_request",
    request_id: id,
    name: "Yui",
    kind: "exec",
    folder_path: "~/Desktop",
    target_path: "",
    command: "pnpm test",
    expires_at: 60_000,
  });
  const w = build([exec("e1"), exec("e2")]);
  const secondClick = (el: HTMLElement | null) =>
    act(async () => void fireEvent.click(el!, { detail: 2 }));

  w.click(w.button("Allow every command until I quit…"));
  await secondClick(w.button("Allow until I quit YUI"));
  expect(w.localAccessAnswers.mock.calls).toEqual([]);

  w.click(w.button("Cancel"));
  await act(async () => w.click(w.button("Run once")));
  w.set([exec("e2")]);
  await secondClick(w.button("Run once"));
  expect(w.localAccessAnswers.mock.calls).toEqual([["e1", "once"]]);
});

it("lists other waiting exec commands in the allow-all warning, consumes Escape until confirm settles, and shows warning expiry", async () => {
  setLocale("en");
  const exec1: AskWindowFrame = {
    type: "local_access_request",
    request_id: "ex1",
    name: "Yui",
    kind: "exec",
    folder_path: "~/Desktop/app",
    target_path: "",
    command: "pnpm vitest run --project unit",
    expires_at: 60_000,
  };
  const exec2: AskWindowFrame = {
    type: "local_access_request",
    request_id: "ex2",
    name: "Yui",
    kind: "exec",
    folder_path: "~/Desktop/other",
    target_path: "",
    command: "pnpm build",
    expires_at: 60_000,
  };
  const folder: AskWindowFrame = {
    type: "local_access_request",
    request_id: "f1",
    name: "Yui",
    kind: "folder_read",
    folder_path: "~/Desktop/docs",
    target_path: "~/Desktop/docs/notes.md",
    expires_at: 60_000,
  };
  const w = build([exec1, exec2, folder]);

  const openLink = w.button("Allow every command until I quit…");
  expect(openLink).not.toBeNull();
  w.click(openLink);

  expect(w.screen.getByRole("alertdialog")).not.toBeNull();
  expect(w.mount.textContent).toContain("Also runs now");
  expect(w.mount.textContent).toContain("pnpm build");
  expect(w.mount.textContent).toContain("in ~/Desktop/other");
  expect(w.button("Later")?.hidden).toBe(false);
  expect(w.timer()).not.toBeNull();

  // Escape closes the warning and returns focus to the Row 3 link without calling Later.
  w.key("Escape");
  expect(w.later).not.toHaveBeenCalled();
  expect(w.screen.queryByRole("alertdialog")).toBeNull();
  expect(document.activeElement).toBe(w.button("Allow every command until I quit…"));

  // While confirm is in flight, Escape does nothing and does not send Later.
  let rejectConfirm!: (err: Error) => void;
  w.localAccessAnswers.mockImplementationOnce(
    () =>
      new Promise<void>((_, reject) => {
        rejectConfirm = reject;
      }),
  );
  w.click(w.button("Allow every command until I quit…"));
  w.click(w.button("Allow until I quit YUI"));
  w.key("Escape");
  expect(w.later).not.toHaveBeenCalled();
  expect(w.screen.queryByRole("alertdialog")).not.toBeNull();

  await act(async () => {
    rejectConfirm(new Error("ipc failed"));
  });

  // Expiry while the warning shows displays the warning-specific expired message.
  w.set([{ ...exec1, phase: "expired", expires_at: undefined }, exec2, folder]);
  expect(w.screen.getByRole("status").textContent).toBe(
    "Time ran out. Allow all commands was not turned on, and nothing ran. Ask her again if you still want to run it.",
  );
});

const COMMAND: AskWindowFrame = {
  type: "local_access_request",
  request_id: "ex1",
  name: "유이",
  kind: "exec",
  folder_path: "~/Desktop/app",
  target_path: "",
  command: "pnpm test",
  expires_at: 60_000,
};

const headIcon = (w: AskWindowHarness) =>
  w.mount.querySelector(".yui-ask-window__head [data-icon]")?.getAttribute("data-icon") ?? null;

it.each<[string, string, AskWindowFrame]>([
  ["a question", "ask", ASK],
  [
    "a Settings request",
    "gear",
    {
      type: "settings_request",
      request_id: "s1",
      name: "유이",
      changes: [{ path: "x", labelKey: "screenshot.label", from: false, to: true }],
    },
  ],
  ["a Plugin request", "plugin", PLUGIN],
  ["a folder request", "folder", { ...COMMAND, kind: "folder_read" } as AskWindowFrame],
  ["a command", "term", COMMAND],
])("heads %s with the %s icon", (_, icon, frame) => {
  expect(headIcon(build([frame]))).toBe(icon);
});

it("turns the head into the allow-all question and back, each read from its top", () => {
  const w = build([COMMAND]);
  const pages = w.mount.querySelector(".yui-ask-window__pages")!;
  const state = () => [headIcon(w), w.title()?.textContent, pages.scrollTop];
  pages.scrollTop = 40;
  w.click(w.button("종료할 때까지 모든 명령어 허용…"));
  const warned = state();
  pages.scrollTop = 40;
  w.key("Escape");
  expect([warned, state()]).toEqual([
    ["warn", "유이의 모든 명령어를 허용할까요?", 0],
    ["term", "유이가 명령을 실행하고 싶어 해요", 0],
  ]);
});

it("names her beside the time left, whose last 10 s take the warn icon", () => {
  const w = build([ASK]);
  const low = () => w.timer()?.querySelector("[data-icon=warn]") != null;
  const early = low();
  w.advance(290_000);
  w.advance(1_000);
  expect([w.screen.queryByText("유이") !== null, early, low()]).toEqual([true, false, true]);
});

it.each<[string, AskWindowFrame]>([
  ["Plugin request", PLUGIN],
  ["command", COMMAND],
])("names her once on a %s, in its title", (_, frame) => {
  const w = build([frame]);
  const head = w.mount.querySelector(".yui-ask-window__head")?.textContent;
  expect(head?.split("유이").length).toBe(2);
});

it("scrolls the card with the up and down arrows, but not from the text field", () => {
  const w = build([ASK]);
  const pages = w.mount.querySelector(".yui-ask-window__pages")!;
  const after = (key: string, target?: Element) => {
    w.key(key, target);
    return pages.scrollTop;
  };
  expect([after("ArrowDown"), after("ArrowDown", w.field()!), after("ArrowUp")]).toEqual([
    56, 56, 0,
  ]);
});

it("marks the card while more of it sits below", () => {
  const w = build([ASK]);
  const pages = w.mount.querySelector<HTMLElement>(".yui-ask-window__pages")!;
  Object.defineProperties(pages, { scrollHeight: { value: 300 }, clientHeight: { value: 100 } });
  const scrollTo = (top: number) => {
    pages.scrollTop = top;
    pages.dispatchEvent(new Event("scroll"));
    return pages.classList.contains("is-clipped");
  };
  expect([scrollTo(0), scrollTo(200)]).toEqual([true, false]);
});

it("reports the shown card on set, on a same-height update, and when focusKey picks another card", () => {
  const w = build([]);
  const shown: string[] = [];
  w.view.onShownCard((key) => shown.push(key));
  act(() => w.view.set([PLUGIN, ASK], "유이"));
  act(() => w.view.set([{ ...PLUGIN, phase: "busy" }], "유이"));
  act(() => w.view.set([PLUGIN, ASK], "유이", "ask:a1"));
  act(() => w.view.set([], "유이"));
  expect(shown).toEqual(["plugin_request:r1", "plugin_request:r1", "ask:a1"]);
});

it("reports the shown card when the pager arrows move to another page", () => {
  const w = build([PLUGIN, ASK]);
  const shown: string[] = [];
  w.view.onShownCard((key) => shown.push(key));
  w.click(w.button(NEXT));
  w.key("ArrowLeft");
  w.key("ArrowRight");
  expect(shown).toEqual(["ask:a1", "plugin_request:r1", "ask:a1"]);
});

it("asks for no new height when a fractional one rounds the other way in its own window", () => {
  const measure: (() => void)[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        measure.push(cb);
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  const layout = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(436);
  try {
    const w = build([ASK]);
    const heights: number[] = [];
    w.view.onHeight((px) => heights.push(px));
    const cut = (px: number) => {
      const pages = w.mount.querySelector(".yui-ask-window__pages")!;
      Object.defineProperty(pages, "scrollHeight", { configurable: true, value: px });
      act(() => {
        for (const cb of measure) cb();
      });
    };
    // The page's 436.4px show whole, then lose their fraction to a window of 436px, then outgrow it.
    for (const px of [0, 1, 0, 40]) cut(px);
    expect(heights).toEqual([436, 476]);
  } finally {
    layout.mockRestore();
    vi.unstubAllGlobals();
  }
});
