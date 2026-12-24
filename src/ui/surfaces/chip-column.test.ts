// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../i18n";
import { attachChipColumn, planColumn } from "./chip-column";

type Kind = "urgent" | "signals" | "threads" | "delegation";

const row = (
  top: number,
  bottom: number,
  kind: Kind = "signals",
  count = 1,
  age = 0,
  pinned = false,
) => ({ top, bottom, kind, count, age, pinned });

describe("planColumn", () => {
  it.each([
    [
      "everything fits: nothing moves",
      { rows: [row(180, 208), row(214, 242)], top: 180, limit: 300 },
      { shift: 0, hide: [], folded: 0, urgentFolded: false },
    ],
    [
      "moved up, the column ends at the limit with every row",
      { rows: [row(70, 98), row(104, 132), row(138, 156)], top: 70, limit: 100 },
      { shift: 56, hide: [], folded: 0, urgentFolded: false },
    ],
    [
      "clamped at the edge, the delegation chip folds first, then the batched row, and the Threads chip stays",
      {
        rows: [
          row(40, 68, "urgent"),
          row(74, 102, "signals", 3),
          row(108, 136, "threads", 2),
          row(142, 170, "delegation"),
        ],
        top: 40,
        limit: 120,
      },
      { shift: 32, hide: [1, 3], folded: 4, urgentFolded: false },
    ],
    [
      "with every other row folded, the oldest urgent group folds and the newest stays",
      {
        rows: [
          row(40, 68, "urgent", 1, 9),
          row(74, 102, "urgent", 1, 5),
          row(108, 136, "signals", 2),
        ],
        top: 40,
        limit: 90,
      },
      { shift: 32, hide: [1, 2], folded: 3, urgentFolded: true },
    ],
    [
      "when even the newest urgent group and the +N row do not fit, only the +N row remains",
      {
        rows: [
          row(40, 68, "urgent", 1, 1),
          row(74, 102, "urgent", 1, 2),
          row(108, 136, "urgent", 1, 3),
          row(142, 170, "signals", 2),
        ],
        top: 40,
        limit: 60,
      },
      { shift: 32, hide: [0, 1, 2, 3], folded: 5, urgentFolded: true },
    ],
    [
      "a row with an open list or sheet never folds: the next oldest urgent group folds in its place",
      {
        rows: [
          row(40, 68, "urgent", 1, 9),
          row(74, 102, "urgent", 1, 5, true),
          row(108, 136, "signals", 2),
        ],
        top: 40,
        limit: 90,
      },
      { shift: 32, hide: [0, 2], folded: 3, urgentFolded: true },
    ],
  ])("%s", (_name, input, plan) => {
    expect(planColumn({ ...input, edge: 8, gap: 6, foldRowHeight: 28 })).toEqual(plan);
  });
});

describe("attachChipColumn", () => {
  // Boxes in the overlay's coordinates; jsdom lays nothing out.
  const boxes = new Map<HTMLElement, [top: number, height: number]>();
  let frames: FrameRequestCallback[];
  let root: HTMLElement;
  let column: HTMLElement;
  let bubble: HTMLElement;
  let statusLabel: HTMLElement;
  let blur: (() => void) | undefined;
  let rows: HTMLElement[];
  const detaches = new Set<() => void>();

  const el = (className: string, parent: HTMLElement): HTMLElement => {
    const made = document.createElement("div");
    made.className = className;
    parent.append(made);
    return made;
  };

  beforeEach(() => {
    setLocale("en");
    frames = [];
    blur = undefined;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const [top, height] = this.classList.contains("yui-chip-column__fold")
        ? [0, 28]
        : (boxes.get(this) ?? [0, 0]);
      return { top, bottom: top + height, height } as DOMRect;
    });
    root = el("yui-ui", document.body);
    bubble = el("yui-bubble", root);
    column = el("yui-chip-column", root);
    column.style.rowGap = "6px";
    statusLabel = el("yui-status", root);
    statusLabel.hidden = true;
  });

  afterEach(() => {
    for (const detach of detaches) detach();
    detaches.clear();
    boxes.clear();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function layout(columnTop: number, rowBoxes: [top: number, height: number, count?: number][]) {
    boxes.set(column, [columnTop, 0]);
    column.style.top = `${columnTop}px`;
    rows = rowBoxes.map(([top, height, count = 1]) => {
      const made = el("row", column);
      made.dataset.chipCount = String(count);
      boxes.set(made, [top, height]);
      return made;
    });
  }

  const attach = () => {
    const detach = attachChipColumn(root, {
      statusLabel,
      onWindowBlur: async (onBlur) => {
        blur = onBlur;
        return () => {};
      },
    });
    const once = () => {
      detaches.delete(once);
      detach();
    };
    detaches.add(once);
    return once;
  };

  async function settle(): Promise<void> {
    await Promise.resolve();
    for (const cb of frames.splice(0)) cb(0);
    await Promise.resolve();
  }

  it("a bubble that has stepped aside is no obstacle", async () => {
    layout(180, [
      [180, 28],
      [214, 28],
      [248, 28],
    ]);
    attach();
    bubble.style.top = "250px";

    bubble.classList.add("is-visible");
    bubble.style.visibility = "hidden";
    await settle();
    const aside = column.style.transform;
    bubble.style.visibility = "";
    await settle();

    expect([aside, column.style.transform]).toEqual(["", "translateY(-34px)"]);
  });

  it("a shown bubble stepping aside for the command list drops its clearance at once", async () => {
    layout(180, [
      [180, 28],
      [214, 28],
      [248, 28],
    ]);
    attach();
    bubble.style.top = "250px";
    bubble.classList.add("is-visible");
    await settle();
    const clearOfBubble = column.style.transform;

    bubble.setAttribute("data-cmd-aside", "");
    await settle();
    const aside = column.style.transform;
    bubble.removeAttribute("data-cmd-aside");
    await settle();

    expect([clearOfBubble, aside, column.style.transform]).toEqual([
      "translateY(-34px)",
      "",
      "translateY(-34px)",
    ]);
  });

  it("folds the rows that still do not fit into one +N row, and dispose removes everything", async () => {
    layout(40, [
      [40, 28],
      [74, 28, 3],
      [108, 28, 2],
      [142, 28, 1],
    ]);
    rows[0]!.toggleAttribute("data-chip-urgent", true);
    const detach = attach();
    bubble.style.top = "128px";

    bubble.classList.add("is-visible");
    await settle();

    const fold = column.querySelector<HTMLElement>(".yui-chip-column__fold");
    expect({
      transform: column.style.transform,
      capped: rows.map((r) => r.classList.contains("is-capped")),
      fold: [fold?.textContent, column.lastElementChild === fold],
      pending: frames.length,
    }).toEqual({
      transform: "translateY(-32px)",
      capped: [false, false, true, true],
      fold: ["+3", true],
      pending: 0,
    });

    detach();

    expect([
      column.style.transform,
      column.querySelectorAll(".is-capped, .yui-chip-column__fold").length,
    ]).toEqual(["", 0]);
  });

  it("a chip that names a lost connection stays while the rows around it fold", async () => {
    layout(40, [
      [40, 28],
      [74, 28, 3],
      [108, 28, 2],
    ]);
    rows[2]!.classList.add("yui-deleg", "is-lost");
    attach();
    bubble.style.top = "94px";

    bubble.classList.add("is-visible");
    await settle();

    expect(rows.map((r) => r.classList.contains("is-capped"))).toEqual([true, true, false]);
  });

  it("with no bubble, rows that pass the window's bottom move the column up", async () => {
    vi.stubGlobal("innerHeight", 300);
    layout(180, [
      [180, 28],
      [214, 28],
      [248, 28],
      [282, 28],
    ]);
    attach();
    await settle();

    expect(column.style.transform).toBe("translateY(-18px)");
  });

  it("with the status label showing, the column moves up no further than 8px under it", async () => {
    layout(180, [[180, 28]]);
    boxes.set(statusLabel, [27, 28]);
    statusLabel.hidden = false;
    statusLabel.classList.add("is-visible");
    attach();
    bubble.style.top = "80px";
    bubble.classList.add("is-visible");
    await settle();
    const underPill = column.style.transform;
    statusLabel.classList.remove("is-visible");
    await settle();

    expect([underPill, column.style.transform]).toEqual([
      "translateY(-117px)",
      "translateY(-136px)",
    ]);
  });

  it("an urgent group folded into +N gives it the urgent dot, and the oldest group folds first", async () => {
    layout(40, [
      [40, 28],
      [74, 28],
      [108, 28, 2],
    ]);
    for (const [index, age] of [
      [0, "9"],
      [1, "5"],
    ] as const) {
      rows[index]!.toggleAttribute("data-chip-urgent", true);
      rows[index]!.dataset.chipAge = age;
    }
    attach();
    bubble.style.top = "98px";
    bubble.classList.add("is-visible");
    await settle();

    const fold = column.querySelector<HTMLElement>(".yui-chip-column__fold");
    expect({
      capped: rows.map((r) => r.classList.contains("is-capped")),
      text: fold?.textContent,
      name: fold?.getAttribute("aria-label"),
      urgent: fold?.classList.contains("yui-sigchip--urgent"),
      dot: fold?.querySelector<HTMLElement>(".yui-sigchip__dot")?.hidden === false,
    }).toEqual({
      capped: [false, true, true],
      text: "+3",
      name: "Show 3 more signals",
      urgent: true,
      dot: true,
    });
  });

  const close: [string, (fold: HTMLElement) => void][] = [
    ["Collapse", (fold) => fold.click()],
    [
      "Escape",
      () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    ],
    [
      "a press outside the column",
      () => bubble.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    ],
    ["the window losing focus", () => blur?.()],
    ["a details sheet showing in the column", () => el("yui-sigdetails", column)],
    ["the delegation list opening", () => el("yui-deleg__list is-open", column)],
  ];

  it.each(
    close,
  )("the +N button shows every folded row over the surface, and %s folds them back", async (_name, act) => {
    vi.stubGlobal("innerHeight", 150);
    layout(40, [
      [40, 28],
      [74, 28, 3],
      [108, 28, 2],
      [142, 28, 1],
    ]);
    rows[0]!.toggleAttribute("data-chip-urgent", true);
    attach();
    bubble.style.top = "128px";
    bubble.classList.add("is-visible");
    await settle();
    const fold = column.querySelector<HTMLElement>(".yui-chip-column__fold")!;
    const state = () => ({
      transform: column.style.transform,
      maxHeight: column.style.maxHeight,
      capped: rows.map((r) => r.classList.contains("is-capped")),
      text: fold.textContent,
      expanded: fold.getAttribute("aria-expanded"),
    });

    fold.click();
    await settle();
    const open = state();
    act(fold);
    await settle();

    expect({ open, closed: state() }).toEqual({
      open: {
        transform: "translateY(-32px)",
        maxHeight: "134px",
        capped: [false, false, false, false],
        text: "Collapse",
        expanded: "true",
      },
      closed: {
        transform: "translateY(-32px)",
        maxHeight: "",
        capped: [false, false, true, true],
        text: "+3",
        expanded: "false",
      },
    });
  });

  it("tapping the folded delegation chip with +N open keeps the chip and its list shown, and +N opens again", async () => {
    layout(40, [
      [40, 28],
      [74, 28, 3],
      [108, 28, 2],
      [142, 28, 1],
    ]);
    rows[0]!.toggleAttribute("data-chip-urgent", true);
    rows[3]!.classList.add("yui-deleg");
    const list = el("yui-deleg__list", rows[3]!);
    attach();
    bubble.style.top = "128px";
    bubble.classList.add("is-visible");
    await settle();
    const fold = column.querySelector<HTMLElement>(".yui-chip-column__fold")!;
    fold.click();
    await settle();

    list.classList.add("is-open");
    await settle();
    const tapped = {
      capped: rows.map((r) => r.classList.contains("is-capped")),
      expanded: fold.getAttribute("aria-expanded"),
    };
    fold.click();
    await settle();

    expect({ tapped, again: fold.getAttribute("aria-expanded") }).toEqual({
      tapped: { capped: [false, true, true, false], expanded: "false" },
      again: "true",
    });
  });
});
