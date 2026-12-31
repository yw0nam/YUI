// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./signal-chips.css", () => ({}));

import type { SignalEnvelope, SignalGroup } from "../../../contract";
import type { SignalRecord } from "../../../io/chat/conversation/signal-history-store";
import { createDelegationChipSettings } from "../../../settings/panels/delegation-chip-settings";
import { setLocale } from "../../../ui/i18n";
import { createSignalChips, type SignalChips } from "./signal-chips";
import { createSignalChipsModel } from "./signal-chips-model";

// Every chips row mounts a React root; each one is unmounted in afterEach.
const created: SignalChips[] = [];

function group(n: number, over: Partial<SignalEnvelope> = {}): SignalGroup {
  return {
    envelope: {
      source: `src${n}`,
      event_type: "ci.failed",
      delivery: "batched",
      event_id: `e${n}`,
      occurred_at: 1,
      label: `label ${n}`,
      ...over,
    },
    items: [{ run: n }],
  };
}

describe("createSignalChips", () => {
  let mount: HTMLElement;
  let history: { rows: SignalRecord[]; subs: Set<() => void> };

  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
    history = { rows: [], subs: new Set() };
  });

  afterEach(() => {
    for (const chips of created.splice(0)) chips.dispose();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function build(groups: SignalGroup[], now?: () => number) {
    const model = createSignalChipsModel({
      now,
      history: {
        records: () => history.rows,
        subscribe: (cb) => {
          history.subs.add(cb);
          return () => history.subs.delete(cb);
        },
      },
    });
    const collapsed = createDelegationChipSettings();
    const chips = createSignalChips({ mount, model, collapsed });
    created.push(chips);
    for (const g of groups) model.add(g);
    return { model, collapsed, chips };
  }

  const chipEls = () => [...mount.querySelectorAll<HTMLElement>(".yui-sigchip")];
  const opener = (i: number) =>
    chipEls()[i]!.querySelector<HTMLButtonElement>(".yui-sigchip__open")!;
  const srcOf = (chip: HTMLElement) => chip.querySelector(".yui-sigchip__src")!.textContent;
  const click = (el: Element) => el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const press = (el: Element, type: "pointerdown" | "pointerup") =>
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1 }));

  it("urgent chips keep a row each and the batched ones share one +N row that expands in place", () => {
    build([
      group(1),
      group(2),
      group(3),
      group(4, { delivery: "urgent" }),
      group(5, { delivery: "urgent" }),
    ]);

    expect(chipEls().map(srcOf)).toEqual(["src4", "src5", "src3"]);
    expect(chipEls().map((c) => [c.dataset.chipCount, c.hasAttribute("data-chip-urgent")])).toEqual(
      [
        ["1", true],
        ["1", true],
        ["3", false],
      ],
    );
    const grouped = chipEls()[2]!;
    const more = grouped.querySelector<HTMLButtonElement>(".yui-sigchip__more")!;
    expect(more.textContent).toBe("+2");
    expect(more.getAttribute("aria-label")).toBe("Show 2 more signals");
    expect(opener(2).getAttribute("aria-label")).toBe(
      "Batched signal from src3: label 3. Show 2 more signals",
    );
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(grouped.querySelector<HTMLButtonElement>(".yui-sigchip__x")!.hidden).toBe(true);

    click(more);

    const region = mount.querySelector<HTMLElement>(".yui-sigchips__list")!;
    expect([...region.querySelectorAll<HTMLElement>(".yui-sigchip")].map(srcOf)).toEqual([
      "src3",
      "src2",
      "src1",
    ]);
    expect(region.parentElement!.dataset.chipCount).toBe("3");
    expect(opener(2).getAttribute("aria-label")).toBe("Batched signal from src3: label 3");
    expect(region.querySelectorAll("[data-chip-count]")).toHaveLength(0);
    expect(region.nextElementSibling).toBe(more);
    expect(more.textContent).toBe("Collapse");
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(opener(3));

    click(more);

    expect(chipEls().map(srcOf)).toEqual(["src4", "src5", "src3"]);
    expect(more.textContent).toBe("+2");
    expect(document.activeElement).toBe(more);
  });

  it("every urgent chip shows outside the scroll region, ten of them included", () => {
    build([
      group(1),
      group(2),
      ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => group(n, { delivery: "urgent" })),
    ]);
    click(mount.querySelector(".yui-sigchip__more")!);

    const root = mount.querySelector(".yui-sigchips")!;
    expect(root.querySelectorAll(":scope > .yui-sigchip--urgent")).toHaveLength(10);
    expect(
      [...mount.querySelectorAll<HTMLElement>(".yui-sigchips__list .yui-sigchip")].map(srcOf),
    ).toEqual(["src2", "src1"]);
  });

  const rows = () => [...mount.querySelectorAll<HTMLElement>(".yui-sigchips > [data-chip-count]")];
  const textsOf = (root: Element) =>
    [...root.querySelectorAll(".yui-sigchip__text")].map((text) => text.textContent);
  const herdr = { source: "herdr", delivery: "urgent" } as const;

  it("urgent chips from one source share one row with the newest label and +N, which unfolds into a scroll box with Collapse under it", () => {
    build([group(1, herdr), group(2, herdr)]);
    const more = () => mount.querySelector<HTMLButtonElement>(".yui-sigchip__more");

    expect({
      rows: rows().length,
      texts: textsOf(mount),
      more: more()?.textContent ?? null,
      cross: rows()[0]!.querySelector<HTMLButtonElement>(".yui-sigchip__x")!.hidden,
    }).toEqual({ rows: 1, texts: ["label 2"], more: "+1", cross: true });

    click(more()!);

    const [row] = rows();
    const list = row!.querySelector(".yui-sigchips__list")!;
    expect({
      rows: rows().length,
      parts: [...row!.children].map((part) => part.className),
      texts: textsOf(list),
      more: more()!.textContent,
      focus: document.activeElement === list.querySelectorAll(".yui-sigchip__open")[1],
    }).toEqual({
      rows: 1,
      parts: ["yui-sigchips__list", "yui-floating-chip yui-sigchip__more"],
      texts: ["label 2", "label 1"],
      more: "Collapse",
      focus: true,
    });

    click(more()!);

    expect([rows().length, textsOf(mount), more()!.textContent]).toEqual([1, ["label 2"], "+1"]);
  });

  it("each urgent source keeps one row in the order its first chip arrived, above the batched row; a row carries its count, its newest chip's time and whether it is urgent", () => {
    let clock = 0;
    const { model } = build([], () => clock);
    for (const [n, over] of [
      [1, herdr],
      [2, { source: "pr", delivery: "urgent" }],
      [3, herdr],
      [4, {}],
      [5, {}],
    ] as const) {
      clock = n * 1000;
      model.add(group(n, over));
    }
    const attrs = () =>
      rows().map((row) => [
        srcOf(row),
        row.dataset.chipCount,
        row.dataset.chipAge,
        row.hasAttribute("data-chip-urgent"),
      ]);
    const rowsAttrs = [
      ["herdr", "2", "3000", true],
      ["pr", "1", "2000", true],
      ["src5", "2", "5000", false],
    ];
    expect(attrs()).toEqual(rowsAttrs);

    click(rows()[0]!.querySelector(".yui-sigchip__more")!);

    expect({
      unfolded: attrs(),
      inner: rows()[0]!.querySelectorAll("[data-chip-count], [data-chip-urgent]").length,
    }).toEqual({ unfolded: rowsAttrs, inner: 0 });
  });

  it("when the chip whose details hold focus leaves, the sheet closes and focus goes to its group's newest pill", () => {
    const { model } = build([group(1, herdr), group(2, herdr)]);
    click(mount.querySelector(".yui-sigchip__more")!);
    click(opener(1));
    const focusedInSheet = mount.querySelector(".yui-sigdetails")?.contains(document.activeElement);

    model.dismiss("e1");

    expect({
      focusedInSheet,
      sheet: mount.querySelector(".yui-sigdetails"),
      focus: document.activeElement === opener(0),
    }).toEqual({ focusedInSheet: true, sheet: null, focus: true });
  });

  it("when the chip whose details hold focus folds behind +N, the sheet closes and focus goes to +N", () => {
    const { model } = build([group(1, herdr)]);
    click(opener(0));

    model.add(group(2, herdr));

    expect({
      sheet: mount.querySelector(".yui-sigdetails"),
      focus: document.activeElement === mount.querySelector(".yui-sigchip__more"),
    }).toEqual({ sheet: null, focus: true });
  });

  it("the chip shows the event type when the group has no label, and the urgent class", () => {
    build([group(1, { label: undefined, delivery: "urgent" })]);

    expect(chipEls()[0]!.classList.contains("yui-sigchip--urgent")).toBe(true);
    expect(chipEls()[0]!.querySelector(".yui-sigchip__text")!.textContent).toBe("ci.failed");
  });

  it("the cross dismisses its chip", () => {
    const { model } = build([group(1), group(2, { delivery: "urgent" })]);

    click(chipEls()[0]!.querySelector(".yui-sigchip__x")!);

    expect(chipEls()).toHaveLength(1);
    expect(model.list().map((i) => i.group.envelope.event_id)).toEqual(["e1"]);
  });

  it("Dismiss in the last chip's details closes the sheet at once", () => {
    build([group(1)]);
    click(opener(0));

    click(mount.querySelector(".yui-sigdetails__dismiss")!);

    expect(mount.querySelector(".yui-sigdetails")).toBeNull();
  });

  it("a tap opens the details with the raw items; Escape closes it", () => {
    build([group(1)]);

    click(opener(0));

    const sheet = mount.querySelector(".yui-sigdetails")!;
    expect(opener(0).getAttribute("aria-expanded")).toBe("true");
    expect(sheet.querySelector(".yui-sigdetails__items")!.textContent).toBe(
      '[\n {\n  "run": 1\n }\n]',
    );

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(mount.querySelector(".yui-sigdetails")).toBeNull();
    expect(opener(0).getAttribute("aria-expanded")).toBe("false");
  });

  it("the details show one sheet at a time", () => {
    build([group(1), group(2, { delivery: "urgent" })]);

    click(opener(0));
    click(opener(1));
    expect(mount.querySelectorAll(".yui-sigdetails")).toHaveLength(1);
    expect(opener(0).getAttribute("aria-expanded")).toBe("false");
  });

  it("a 500 ms hold folds every chip to its dot and swallows the release click", () => {
    const { collapsed } = build([group(1)]);

    press(opener(0), "pointerdown");
    vi.advanceTimersByTime(500);
    press(opener(0), "pointerup");
    click(opener(0));

    expect(collapsed.get().collapsed).toBe(true);
    expect(mount.querySelector(".yui-sigchips")!.classList.contains("is-mini")).toBe(true);
    expect(mount.querySelector(".yui-sigdetails")).toBeNull();
  });

  it("a shorter press opens the details instead of folding", () => {
    const { collapsed } = build([group(1)]);

    press(opener(0), "pointerdown");
    vi.advanceTimersByTime(499);
    press(opener(0), "pointerup");
    click(opener(0));

    expect(collapsed.get().collapsed).toBe(false);
    expect(mount.querySelectorAll(".yui-sigdetails")).toHaveLength(1);
  });

  it("follows the shared fold store from outside, and a click while folded unfolds", () => {
    const { collapsed } = build([group(1)]);

    collapsed.setCollapsed(true);
    expect(mount.querySelector(".yui-sigchips")!.classList.contains("is-mini")).toBe(true);

    click(opener(0));
    expect(collapsed.get().collapsed).toBe(false);
    expect(mount.querySelector(".yui-sigchips")!.classList.contains("is-mini")).toBe(false);
    expect(mount.querySelector(".yui-sigdetails")).toBeNull();
  });

  it("a history update and a new signal keep each chip's element, so focus and the pulse survive", () => {
    const { model } = build([group(1), group(2), group(3, { delivery: "urgent" })]);
    const [urgent, grouped] = chipEls();
    opener(1).focus();

    history.rows = [
      {
        turn_id: "t1",
        event_id: "e2",
        source: "src2",
        event_type: "ci.failed",
        label: "label 2",
        delivery: "batched",
        ts: 1,
        said: "Seen.",
        occurred_at: 0,
      },
    ];
    for (const cb of history.subs) cb();
    model.add(group(4, { delivery: "urgent" }));

    expect(chipEls().map(srcOf)).toEqual(["src3", "src4", "src2"]);
    expect([chipEls()[0]!.isSameNode(urgent!), chipEls()[2]!.isSameNode(grouped!)]).toEqual([
      true,
      true,
    ]);
    expect(document.activeElement).toBe(grouped!.querySelector(".yui-sigchip__open"));
  });

  it("a second batched signal turns the single chip into the grouped row, urgent chips untouched", () => {
    const { model } = build([group(1, { delivery: "urgent" }), group(2)]);
    const urgent = chipEls()[0]!;
    expect(chipEls()[1]!.dataset.chipCount).toBe("1");
    expect(chipEls()[1]!.querySelector(".yui-sigchip__more")).toBeNull();

    model.add(group(3));

    expect(chipEls().map(srcOf)).toEqual(["src1", "src3"]);
    expect(chipEls()[0]!.isSameNode(urgent)).toBe(true);
    expect(chipEls()[1]!.dataset.chipCount).toBe("2");
    expect(chipEls()[1]!.querySelector(".yui-sigchip__more")!.textContent).toBe("+1");
  });

  it("cannot re-add is-visible after the chips empty before the queued frame runs", () => {
    const queued = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    vi.mocked(globalThis.requestAnimationFrame).mockImplementation((cb) => {
      queued.set(++frameId, cb);
      return frameId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => {
      queued.delete(id);
    });

    const { model } = build([group(1)]);
    model.dismiss("e1");

    for (const cb of queued.values()) cb(0);
    expect(mount.querySelector(".yui-sigchips")!.classList.contains("is-visible")).toBe(false);
  });

  it("the details take focus on the close button and give it back to the chip without scrolling", () => {
    build([group(1)]);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    click(opener(0));
    expect(document.activeElement).toBe(mount.querySelector(".yui-sigdetails__close"));
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });

    focus.mockClear();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.activeElement).toBe(opener(0));
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });
});
