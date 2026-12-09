// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessRequest, Terminal } from "../../../../contract";
import { createRequestCard } from "./request-card";

const NOW = 1_789_365_900_000;
const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, "animate");

interface FakeLeave {
  cancel: ReturnType<typeof vi.fn>;
  resolve(): void;
}

/** Stands in for Web Animations, keeping each leave's finished promise pending until the test settles it. */
function stubAnimate(): FakeLeave[] {
  const calls: FakeLeave[] = [];
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value: vi.fn(() => {
      let resolve!: () => void;
      const finished = new Promise<void>((done) => {
        resolve = () => done();
      });
      const leave: FakeLeave = { cancel: vi.fn(), resolve: () => resolve() };
      calls.push(leave);
      return { finished, cancel: leave.cancel };
    }),
  });
  return calls;
}

function terminal(id = "t1"): Terminal {
  return {
    id,
    owner: { kind: "user" },
    title: `~/${id}`,
    openedAt: NOW,
    exitCode: null,
    access: null,
    lastCommand: null,
  };
}

function request(id: string, kind: "read" | "write" = "read"): AccessRequest {
  return {
    id,
    terminalId: "t1",
    presetId: "yui",
    kind,
    text: kind === "write" ? "npm test" : null,
    deadline: NOW + 60_000,
  };
}

function build() {
  const card = createRequestCard({
    now: () => NOW,
    preset: (id) => ({ id, name: id }),
    answer: async () => {},
    onShow: () => {},
  });
  document.body.append(card.el);
  return card;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (originalAnimate) Object.defineProperty(Element.prototype, "animate", originalAnimate);
  else delete (Element.prototype as { animate?: unknown }).animate;
  document.body.innerHTML = "";
});

describe("createRequestCard — leaving the card", () => {
  it("hides the card a floor after the leave finishes when the animation never finishes", () => {
    const calls = stubAnimate();
    const card = build();
    card.render([request("r1")], [terminal()], "t1");
    expect(card.el.hidden).toBe(false);

    card.render([], [terminal()], "t1");
    expect(card.el.hidden).toBe(false);

    // The leave's 140ms plays out; the floor adds 60ms on top of it.
    vi.advanceTimersByTime(199);
    expect(card.el.hidden).toBe(false);
    vi.advanceTimersByTime(1);
    expect(card.el.hidden).toBe(true);
    expect(calls[0]!.cancel).toHaveBeenCalledTimes(1);
  });

  it("keeps a card that re-enters while the previous leave still runs, and the old leave cannot hide it", async () => {
    const calls = stubAnimate();
    const card = build();
    card.render([request("r1")], [terminal()], "t1");
    card.render([], [terminal()], "t1");

    vi.advanceTimersByTime(30);
    card.render([request("r2", "write")], [terminal()], "t1");

    expect(calls[0]!.cancel).toHaveBeenCalledTimes(1);
    expect({
      hidden: card.el.hidden,
      text: card.el.querySelector("pre")?.textContent,
    }).toEqual({ hidden: false, text: "npm test" });

    calls[0]!.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(60);

    expect({ hidden: card.el.hidden, text: card.el.querySelector("pre")?.textContent }).toEqual({
      hidden: false,
      text: "npm test",
    });
  });

  it("cancels the leave on dispose, so it cannot hide the card after teardown", () => {
    const calls = stubAnimate();
    const card = build();
    card.render([request("r1")], [terminal()], "t1");
    card.render([], [terminal()], "t1");

    card.dispose();
    vi.advanceTimersByTime(400);

    expect({ cancel: calls[0]!.cancel.mock.calls.length, hidden: card.el.hidden }).toEqual({
      cancel: 1,
      hidden: false,
    });
  });
});
