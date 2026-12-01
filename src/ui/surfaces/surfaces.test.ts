// @vitest-environment jsdom
/**
 * Tests for surfaces.ts — the compose shim wiring speech-bubble.ts and
 * text-input.ts behind createSurfaces() and forwarding tool status to the
 * ToolStatus it is given. Per-surface behavior is tested alongside its module
 * (speech-bubble.test.ts, text-input.test.ts, status-label.test.ts); this file
 * covers what the shim owns.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// CSS imports are not handled in jsdom — mock them
vi.mock("./surfaces.css", () => ({}));
vi.mock("../tokens.css", () => ({}));

import { createReasoningStore } from "../../io/bridge/reasoning/reasoning-store";
import { INTERACTIVE_OVERLAY_SELECTORS } from "./interactive-overlay";
import { createSurfaces } from "./surfaces";
import { noTool } from "./test-helpers";

function makeSurfaces() {
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  const tool = { showTool: vi.fn(), finishTool: vi.fn(), hideTool: vi.fn() };
  const s = createSurfaces({ mount, tool });
  return { s, mount, tool };
}

describe("tool status — forwarded, never rendered", () => {
  it("hands showTool/finishTool/hideTool to the given ToolStatus and draws no chip of its own", () => {
    const { s, mount, tool } = makeSurfaces();

    s.showTool("web_search");
    expect(mount.textContent).not.toContain("Searching…");
    s.finishTool();
    s.hideTool();

    expect(tool.showTool).toHaveBeenCalledWith("web_search");
    expect(tool.finishTool).toHaveBeenCalledTimes(1);
    expect(tool.hideTool).toHaveBeenCalledTimes(1);

    s.dispose();
    mount.remove();
  });
});

describe("bubble ↔ input coordination — input must not obscure the bubble", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }
  function form(): HTMLElement {
    return mount.querySelector(".yui-input") as HTMLElement;
  }

  it("lifts the bubble above the input while the input is open", () => {
    s.beginSpeech();
    s.pushSpeech("I am speaking while you open the input.");
    // anchor the input near the feet, then summon it
    s.setInputAnchor(40);
    s.summonInput();

    // form is revealed synchronously (is-open is rAF-gated, so check hidden)
    expect(form().hidden).toBe(false);
    // bubble enters an input-aware mode and gets a lifted bottom anchor
    expect(bubble().classList.contains("is-above-input")).toBe(true);
    expect(bubble().style.getPropertyValue("--yui-bubble-bottom")).not.toBe("");
  });

  it("restores the bubble's normal position when the input closes", () => {
    s.beginSpeech();
    s.pushSpeech("Speaking.");
    s.setInputAnchor(40);
    s.summonInput();
    expect(bubble().classList.contains("is-above-input")).toBe(true);

    s.dismissInput();
    // dismiss animates out; drive the transitionend that finalises close
    const te = new Event("transitionend") as TransitionEvent & { propertyName: string };
    Object.defineProperty(te, "propertyName", { value: "opacity", configurable: true });
    form().dispatchEvent(te);

    expect(bubble().classList.contains("is-above-input")).toBe(false);
    expect(bubble().style.getPropertyValue("--yui-bubble-bottom")).toBe("");
  });

  it("tracks the feet anchor changing while the input stays open", () => {
    s.setInputAnchor(40);
    s.summonInput();
    const first = bubble().style.getPropertyValue("--yui-bubble-bottom");

    // feet move up → input bottom grows → bubble must lift further
    s.setInputAnchor(160);
    const second = bubble().style.getPropertyValue("--yui-bubble-bottom");

    expect(parseFloat(second)).toBeGreaterThan(parseFloat(first));
  });
});

describe("name plate — on the docked bubble", () => {
  it("rides the bubble when asked for: responding while speech streams, thinking while busy", () => {
    const mount = document.createElement("div");
    const s = createSurfaces({ mount, tool: noTool, namePlate: true });
    const plate = mount.querySelector<HTMLElement>(".yui-bubble .yui-plate")!;
    expect(s.plate?.el).toBe(plate);

    s.beginSpeech();
    expect(plate.dataset.state).toBe("responding");
    s.endSpeech();
    s.setBusy(true);
    expect(plate.dataset.state).toBe("thinking");
    s.dispose();
  });

  it("is absent unless asked for", () => {
    const mount = document.createElement("div");
    const s = createSurfaces({ mount, tool: noTool });
    expect(mount.querySelector(".yui-plate")).toBeNull();
    expect("plate" in s).toBe(false);
    s.dispose();
  });
});

describe("bubble structure — edge tools outside the scrolling box", () => {
  it("keeps the tools out of the box, and the box holds the text", () => {
    const { s, mount } = makeSurfaces();
    const bubble = mount.querySelector<HTMLElement>(".yui-bubble")!;
    const tools = bubble.querySelector<HTMLElement>(".yui-bubble__tools")!;
    const box = bubble.querySelector<HTMLElement>(".yui-bubble__box")!;

    expect(tools.parentElement?.className).toBe("yui-bubble__float");
    expect(box.parentElement?.className).toBe("yui-bubble__frame");
    expect(box.contains(tools)).toBe(false);
    expect(box.querySelector(".yui-bubble__text")).not.toBeNull();
    expect(box.querySelector(".yui-bubble__caret")).not.toBeNull();

    s.dispose();
    mount.remove();
  });

  it("marks the bubble scrollable when the box's scroller overflows", () => {
    const { s, mount } = makeSurfaces();
    const bubble = mount.querySelector<HTMLElement>(".yui-bubble")!;
    const scroller = bubble.querySelector<HTMLElement>(".yui-bubble__scroll")!;
    Object.defineProperty(scroller, "scrollHeight", { value: 480, configurable: true });
    Object.defineProperty(scroller, "clientHeight", { value: 240, configurable: true });

    s.beginSpeech();
    s.pushSpeech("A reply longer than the box.");

    expect(bubble.classList.contains("is-scrollable")).toBe(true);

    s.dispose();
    mount.remove();
  });
});

describe("composer — three equal icon buttons", () => {
  it("renders attach, pop-out and send as buttons carrying an SVG and no glyph text", () => {
    const { s, mount } = makeSurfaces();
    const buttons = [...mount.querySelectorAll<HTMLButtonElement>(".yui-input__row > button")];

    const names = ["yui-input__attach", "yui-input__pop", "yui-input__send"];
    expect(buttons).toHaveLength(3);
    buttons.forEach((button, i) => {
      expect(button.classList.contains(names[i])).toBe(true);
      expect(button.querySelector("svg")).not.toBeNull();
      expect(button.textContent?.trim()).toBe("");
    });

    s.dispose();
    mount.remove();
  });
});

describe("reasoning disclosure — only when a reasoning source is given", () => {
  let mount: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    mount.remove();
    vi.useRealTimers();
  });

  const bubble = (): HTMLElement => mount.querySelector<HTMLElement>(".yui-bubble")!;
  const think = (): HTMLDetailsElement =>
    mount.querySelector<HTMLDetailsElement>(".yui-bubble__think")!;
  const thinkText = (): HTMLElement => mount.querySelector<HTMLElement>(".yui-bubble__think-text")!;
  const shown = (): boolean => !bubble().hidden && bubble().classList.contains("is-visible");

  const DWELL = 1000;

  function build() {
    const reasoning = createReasoningStore();
    const s = createSurfaces({ mount, tool: noTool, reasoning, dwellMs: DWELL });
    return { s, reasoning };
  }

  it("renders no disclosure in the pet window, which passes no reasoning", () => {
    const s = createSurfaces({ mount, tool: noTool });
    expect(mount.querySelector(".yui-bubble__think")).toBeNull();
    s.dispose();
  });

  it("sits inside the box's scroller, under the quoted line, before the text, and stays hidden while the text is empty", () => {
    const { s } = build();
    const scroller = mount.querySelector<HTMLElement>(".yui-bubble__box > .yui-bubble__scroll")!;

    expect(scroller.firstElementChild).toBe(mount.querySelector(".yui-bubble__quote"));
    expect(scroller.children[1]).toBe(think());
    expect(scroller.children[2]).toBe(mount.querySelector(".yui-bubble__text"));
    expect(think().hidden).toBe(true);
    s.dispose();
  });

  it("shows the bubble on the first live delta with the disclosure closed and its summary showing", () => {
    const { s, reasoning } = build();

    reasoning.append("checking the logs");
    vi.advanceTimersByTime(20);

    expect(shown()).toBe(true);
    expect(think().hidden).toBe(false);
    expect(think().open).toBe(false);
    expect(thinkText().textContent).toBe("checking the logs");
    expect(mount.querySelector(".yui-bubble__text")!.textContent).toBe("");
    s.dispose();
  });

  it("keeps the live text scrolled to its end", () => {
    const { s, reasoning } = build();
    reasoning.append("line one");
    Object.defineProperty(thinkText(), "scrollHeight", { value: 300, configurable: true });

    reasoning.append("\nline two");

    expect(thinkText().scrollTop).toBe(300);
    s.dispose();
  });

  it("closes the disclosure when the reasoning is finalized, keeping the text", () => {
    const { s, reasoning } = build();
    reasoning.append("hmm");

    reasoning.finish("hmm, done");

    expect(think().hidden).toBe(false);
    expect(think().open).toBe(false);
    expect(thinkText().textContent).toBe("hmm, done");
    s.dispose();
  });

  // Only the first delta of a live cycle reveals the bubble, so hiding it sticks for stale text.
  it("does not bring a hidden bubble back for a finalized reasoning update", () => {
    const { s, reasoning } = build();
    reasoning.append("hmm");
    vi.advanceTimersByTime(20);
    expect(shown()).toBe(true);

    s.hideSpeech();
    vi.advanceTimersByTime(400);
    expect(bubble().hidden).toBe(true);

    reasoning.append(" more");
    reasoning.finish("hmm more");
    vi.advanceTimersByTime(20);

    expect(bubble().hidden).toBe(true);
    expect(bubble().classList.contains("is-visible")).toBe(false);
    s.dispose();
  });

  it("hides a reasoning-only bubble when the turn stops mid-reasoning", () => {
    const { s, reasoning } = build();
    reasoning.append("hmm");
    vi.advanceTimersByTime(20);
    expect(shown()).toBe(true);

    reasoning.interrupt();
    vi.advanceTimersByTime(400);

    expect(bubble().hidden).toBe(true);
    s.dispose();
  });

  it("fades a reasoning-only bubble after the dwell once a silent reply finalizes it", () => {
    const { s, reasoning } = build();
    reasoning.append("hmm");
    vi.advanceTimersByTime(20);

    reasoning.finish("hmm, nothing to say");
    vi.advanceTimersByTime(DWELL - 100);
    expect(shown()).toBe(true);

    vi.advanceTimersByTime(600);
    expect(bubble().hidden).toBe(true);
    s.dispose();
  });

  it("keeps the bubble up when a new cycle starts inside the previous reply's dwell", () => {
    const { s, reasoning } = build();
    s.beginSpeech();
    s.pushSpeech("Reply one.");
    s.endSpeech();
    vi.advanceTimersByTime(DWELL / 2);

    reasoning.append("turn two");
    vi.advanceTimersByTime(DWELL + 500);
    reasoning.append(" goes on");

    expect(shown()).toBe(true);
    expect(think().open).toBe(false);
    s.dispose();
  });

  it("holds the bubble through a live cycle when the previous reply's playback ends inside it", () => {
    const { s, reasoning } = build();
    s.beginSpeech();
    s.pushSpeech("Reply one.");
    s.endSpeech({ defer: true });
    reasoning.append("turn two");

    s.finishSpeech();
    vi.advanceTimersByTime(DWELL + 500);
    expect(shown()).toBe(true);

    reasoning.finish("turn two");
    vi.advanceTimersByTime(DWELL + 500);
    expect(bubble().hidden).toBe(true);
    s.dispose();
  });

  it("leaves the streaming speech and its caret alone when a cycle starts mid-reply", () => {
    const { s, reasoning } = build();
    s.beginSpeech();
    s.pushSpeech("hello");
    reasoning.append("hmm");
    vi.advanceTimersByTime(60);
    s.pushSpeech(" world");
    vi.advanceTimersByTime(1000);

    expect(mount.querySelector(".yui-bubble__text")!.textContent).toBe("hello world");
    expect(bubble().classList.contains("is-streaming")).toBe(true);
    s.dispose();
  });

  it("lets the summary open it, keeps it open through the live cycle, and closes it when the cycle ends", () => {
    const { s, reasoning } = build();
    reasoning.append("hmm");

    think().querySelector<HTMLElement>("summary")!.click();
    expect(think().open).toBe(true);
    reasoning.append(" more");
    expect(think().open).toBe(true);

    reasoning.finish("hmm more");
    expect(think().open).toBe(false);
    s.dispose();
  });

  it("marks the bubble scrollable when reasoning pushes the box past its cap", () => {
    const { s, reasoning } = build();
    const scroller = mount.querySelector<HTMLElement>(".yui-bubble__scroll")!;
    Object.defineProperty(scroller, "scrollHeight", { value: 480, configurable: true });
    Object.defineProperty(scroller, "clientHeight", { value: 240, configurable: true });

    reasoning.append("a long chain of thought");

    expect(bubble().classList.contains("is-scrollable")).toBe(true);
    s.dispose();
  });
});

describe("pop buttons — only with a pop target", () => {
  const popButtons = (mount: HTMLElement): HTMLButtonElement[] => [
    mount.querySelector<HTMLButtonElement>(".yui-bubble__pop")!,
    mount.querySelector<HTMLButtonElement>(".yui-input__pop")!,
  ];

  it("shows both pop buttons when a pop target is given", () => {
    const mount = document.createElement("div");
    const s = createSurfaces({ mount, tool: noTool, onPop: () => {} });

    for (const button of popButtons(mount)) expect(button.hidden).toBe(false);

    s.dispose();
  });

  it("hides both pop buttons without a pop target", () => {
    const mount = document.createElement("div");
    const s = createSurfaces({ mount, tool: noTool });

    for (const button of popButtons(mount)) expect(button.hidden).toBe(true);

    s.dispose();
  });
});

describe("Command list — the bubble steps aside while it is open", () => {
  it("takes the bubble out of the pointer targets while the list is open, and gives it back when it closes", () => {
    const { s, mount } = makeSurfaces();
    const bubbleTargets = () =>
      INTERACTIVE_OVERLAY_SELECTORS.flatMap((sel) => [...mount.querySelectorAll(sel)]).filter(
        (el) => el.closest(".yui-bubble"),
      ).length;
    s.setCommands([{ name: "status", description: "Show session info", args: "" }]);
    s.beginSpeech();
    s.pushSpeech("hello");
    s.endSpeech({ defer: true });
    const shown = bubbleTargets();
    s.summonInput();
    const field = mount.querySelector<HTMLTextAreaElement>(".yui-input__field")!;
    const type = (value: string) => {
      field.value = value;
      field.setSelectionRange(value.length, value.length);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };

    type("/");
    const withList = bubbleTargets();
    type("");

    expect([shown > 0, withList, bubbleTargets() === shown]).toEqual([true, 0, true]);
    s.dispose();
    mount.remove();
  });
});

describe("Ask card — the bubble steps aside while one shows", () => {
  it("takes the bubble out of the pointer targets while the card shows, and gives it back when the card hides", () => {
    const { s, mount } = makeSurfaces();
    const bubbleTargets = () =>
      INTERACTIVE_OVERLAY_SELECTORS.flatMap((sel) => [...mount.querySelectorAll(sel)]).filter(
        (el) => el.closest(".yui-bubble"),
      ).length;
    s.beginSpeech();
    s.pushSpeech("hello");
    s.endSpeech({ defer: true });
    const shown = bubbleTargets();

    s.setAsks([
      {
        type: "ask",
        ask: { ask_id: "a1", prompt: "Run it?", choices: [], text: true },
        expires_at: Date.now() + 60_000,
      },
    ]);
    const withCard = bubbleTargets();
    s.setAsks([]);

    expect([shown > 0, withCard, bubbleTargets() === shown]).toEqual([true, 0, true]);
    s.dispose();
    mount.remove();
  });
});

it("sends the mounted Ask card's picked choice to the registered Answer handler", () => {
  const { s, mount } = makeSurfaces();
  const answer = vi.fn(() => true);
  s.onAskAnswer(answer);
  s.setAsks([
    {
      type: "ask",
      ask: {
        ask_id: "a1",
        prompt: "Run it?",
        choices: [{ id: "once", label: "Allow Once" }],
        text: false,
      },
    },
  ]);
  mount.querySelector<HTMLButtonElement>(".yui-answer__choices button")!.click();
  mount.querySelector<HTMLButtonElement>(".yui-answer__send")!.click();
  expect(answer).toHaveBeenCalledExactlyOnceWith({ ask_id: "a1", choice: "once" });
  s.dispose();
  mount.remove();
});

describe("Skill commands from the pet window's input", () => {
  const THREAD = { id: "gmail:18c2", source: "gmail", title: "Quote reply" };
  const addPlugin = (read: () => Promise<string>) => ({
    name: "add-plugin",
    description: "Add a capability",
    hint: "what to add",
    read,
  });

  function send(text: string, skills: ReturnType<typeof addPlugin>[]) {
    const { s, mount } = makeSurfaces();
    const submit = vi.fn();
    s.onSubmit(submit);
    s.setSkills(skills);
    s.setThreads([THREAD]);
    s.summonInput();
    const field = mount.querySelector<HTMLTextAreaElement>(".yui-input__field")!;
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    return { s, mount, submit, field };
  }

  it("sends the typed text with the skill's body and the attached Threads", async () => {
    const { s, mount, submit, field } = send("/add-plugin Obsidian vault", [
      addPlugin(async () => "Add a plugin."),
    ]);
    await vi.waitFor(() => expect(submit).toHaveBeenCalled());

    expect([submit.mock.calls, field.value]).toEqual([
      [["Obsidian vault", [], [THREAD], { name: "add-plugin", body: "Add a plugin." }]],
      "",
    ]);
    s.dispose();
    mount.remove();
  });

  it.each([
    ["names no listed skill", "/obsidian-notes:daily today", async () => "Add a plugin."],
    [
      "has a body the host cannot read",
      "/add-plugin Obsidian vault",
      async () => {
        throw "unknown plugin skill: add-plugin";
      },
    ],
  ])("sends a line that %s as plain text", async (_, text, read) => {
    const { s, mount, submit } = send(text, [addPlugin(read)]);
    await vi.waitFor(() => expect(submit).toHaveBeenCalled());

    expect(submit.mock.calls).toEqual([[text, [], [THREAD]]]);
    s.dispose();
    mount.remove();
  });
});
