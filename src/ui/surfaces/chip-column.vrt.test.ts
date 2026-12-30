// The chip column beside the bubble and the Character menu, measured with the real stylesheets in WebKit.
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../styles.css";
import type { AccessRequest } from "../../contract";
import { createSignalChips } from "../../features/signals/ui/signal-chips";
import { createSignalChipsModel } from "../../features/signals/ui/signal-chips-model";
import { createThreadsChip } from "../../features/threads/ui/chip/threads-chip";
import { createDelegationsStore } from "../../io/bridge/delegations/delegations-store";
import type { WebSocketClientState } from "../../io/chat/websocket/websocket-client";
import { createDominantHandSettings } from "../../settings/avatar/dominant-hand-settings";
import { createDelegationChipSettings } from "../../settings/panels/delegation-chip-settings";
import { createDelegationChip } from "../chips/delegation-chip";
import { shiftOf } from "../chips/fit-sheet";
import { setLocale } from "../i18n";
import { attachChipColumn } from "./chip-column";
import { wireChipColumnSide } from "./chip-column-side";
import { INTERACTIVE_OVERLAY_SELECTORS } from "./interactive-overlay";
import { createSurfaces } from "./surfaces";
import { noTool } from "./test-helpers";

const disposers: (() => void)[] = [];

beforeEach(async () => {
  setLocale("en");
  document.body.innerHTML =
    '<div id="app"><div class="yui-root"><div class="yui-stage"></div></div></div>';
  await page.viewport(400, 600);
});

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

/** Three batched signals and, unless left out, two urgent ones; two waiting Threads and one running task. */
function build({ urgent = true, namePlate = false } = {}) {
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    bubbleDisplay: () => "keep",
    namePlate,
  });
  const mount = surfaces.chipColumn;
  const collapsed = createDelegationChipSettings();
  const model = createSignalChipsModel({
    history: { records: () => [], subscribe: () => () => {} },
  });
  const signals = createSignalChips({ mount, model, collapsed });
  for (const [n, delivery] of [
    [1, "batched"],
    [2, "batched"],
    [3, "batched"],
    ...(urgent
      ? ([
          [4, "urgent"],
          [5, "urgent"],
        ] as const)
      : []),
  ] as const) {
    model.add({
      envelope: {
        source: `ci${n}`,
        event_type: "ci.failed",
        delivery,
        event_id: `e${n}`,
        occurred_at: 1,
      },
      items: [],
    });
  }
  const threads = createThreadsChip({ mount, collapsed, onOpen() {}, isDndOn: () => false });
  threads.updateRequests(
    ["r1", "r2"].map(
      (id): AccessRequest => ({
        id,
        terminalId: "t1",
        presetId: "p1",
        kind: "read",
        text: null,
        deadline: Date.now() + 60_000,
      }),
    ),
  );
  const store = createDelegationsStore();
  const ready: WebSocketClientState = {
    kind: "ready",
    chat_id: "c1",
    base_url: "http://127.0.0.1:8646",
  };
  const tasks = createDelegationChip({
    mount,
    store,
    collapsed,
    webSocketState: { getState: () => ready, onState: () => () => {} },
    onOpenSettings() {},
  });
  store.replace([{ id: "d1", title: "work", started_at: Date.now(), state: "running" }]);
  const statusLabel = document.createElement("div");
  statusLabel.hidden = true;
  const detach = attachChipColumn(surfaces.el, {
    statusLabel,
    onWindowBlur: async () => () => {},
  });
  disposers.push(surfaces.dispose, signals.dispose, threads.dispose, tasks.dispose, detach);
  return { surfaces, column: mount, threads, collapsed, model };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  // Entrances (the chips' fades and slides) end here; the endless ones (the bubble's 3px bob) hold at their start, so a measure does not depend on when it runs.
  for (const animation of document.getAnimations()) {
    if (animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY) {
      animation.finish();
      continue;
    }
    animation.pause();
    animation.currentTime = 0;
  }
  await new Promise(requestAnimationFrame);
}

type Built = ReturnType<typeof build>;

/** Shows a bubble at its cap and waits until its first page is typed (a reply this long pages). */
async function showBubble({ surfaces }: Built): Promise<void> {
  surfaces.beginSpeech();
  surfaces.pushSpeech(
    "- one\n- two\n- three\n- four\n- five\n- six\n- seven\n- eight\n- nine\n- ten",
  );
  surfaces.endSpeech({ defer: true });
  const bubble = document.querySelector<HTMLElement>(".yui-bubble")!;
  while (bubble.classList.contains("is-typing")) await new Promise(requestAnimationFrame);
}

const shown = (column: HTMLElement): HTMLElement[] =>
  [...column.querySelectorAll<HTMLElement>("[data-chip-count], .yui-chip-column__fold")].filter(
    (el) => el.getClientRects().length > 0,
  );
const columnBottom = (column: HTMLElement): number =>
  Math.max(...shown(column).map((el) => el.getBoundingClientRect().bottom));
const chipTargets = (column: HTMLElement): Element[] =>
  INTERACTIVE_OVERLAY_SELECTORS.flatMap((s) => [...document.querySelectorAll(s)]).filter((el) =>
    column.contains(el),
  );

it("sits at its place with nothing under it, and ends 8px above a bubble at its cap", async () => {
  // The character window's capped bubble reaches the column only in a window shorter than 400x600.
  await page.viewport(400, 460);
  const built = build();
  const { surfaces, column } = built;
  await settle();
  const alone = { transform: getComputedStyle(column).transform, rows: shown(column).length };

  await showBubble(built);
  await settle();
  const bubbleTop = surfaces.el.querySelector(".yui-bubble")!.getBoundingClientRect().top;

  expect({ alone, gap: Math.round(bubbleTop - columnBottom(column)) }).toEqual({
    alone: { transform: "none", rows: 5 },
    gap: 8,
  });
});

it("in a 190x244 window over a bubble at its cap folds the other rows and all but one urgent row into a +N button with the urgent dot", async () => {
  await page.viewport(190, 244);
  const built = build();
  const { column, threads } = built;
  await showBubble(built);
  await settle();

  const fold = column.querySelector(".yui-chip-column__fold");
  expect({
    rows: shown(column).map((el) =>
      el === fold ? el.textContent : el.hasAttribute("data-chip-urgent"),
    ),
    dot: drawn(fold?.querySelector(".yui-sigchip__dot") ?? null),
    threadsSlot: threads.slotRect().height,
  }).toEqual({ rows: [true, "+7"], dot: true, threadsSlot: 28 });
});

it("in a 190x200 window over a bubble at its cap only the +N button remains; pressing it shows every row above the bubble, scrolling inside the window with Collapse at the end, and Escape folds them back", async () => {
  await page.viewport(190, 200);
  const built = build();
  const { surfaces, column } = built;
  await showBubble(built);
  await settle();
  const fold = column.querySelector<HTMLElement>(".yui-chip-column__fold");
  const rows = () =>
    shown(column).map((el) => (el === fold ? el.textContent : el.dataset.chipCount));
  const folded = rows();

  fold?.click();
  await settle();
  const end = fold?.getBoundingClientRect().bottom ?? 0;
  const chip = column.querySelector(".yui-threadchip")!.getBoundingClientRect();
  const open = {
    rows: rows(),
    collapseAt: Math.round(end),
    scrolls: column.scrollHeight > column.clientHeight,
    overBubble:
      surfaces.el.querySelector(".yui-bubble")!.getBoundingClientRect().top < chip.top &&
      column.contains(document.elementFromPoint(chip.x + chip.width / 2, chip.y + chip.height / 2)),
  };
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  await settle();

  expect({ folded, open, closed: rows() }).toEqual({
    folded: ["+8"],
    open: {
      rows: ["1", "1", "3", "2", "1", "Collapse"],
      collapseAt: 192,
      scrolls: true,
      overBubble: true,
    },
    closed: ["+8"],
  });
});

it("in a 400x600 window eleven blocked herdr panes and a bubble at its cap keep the column 8px or more above the bubble and under the window's top, the newest pane shown", async () => {
  const built = build();
  const { column, model, surfaces } = built;
  for (let n = 1; n <= 11; n++) {
    model.add({
      envelope: {
        source: "herdr",
        event_type: "agent.blocked",
        label: `pane ${n} · claude · ibricks41`,
        delivery: "urgent",
        event_id: `ibricks41:${n}`,
        occurred_at: n,
      },
      items: [],
    });
  }
  await showBubble(built);
  await settle();

  const bubbleTop = surfaces.el.querySelector(".yui-bubble")!.getBoundingClientRect().top;
  const tops = shown(column).map((el) => el.getBoundingClientRect().top);
  expect({
    aboveBubble: bubbleTop - columnBottom(column) >= 7.5,
    underTop: Math.min(...tops) >= 7.5,
    newest: [...column.querySelectorAll(".yui-sigchip__text")].some(
      (el) => drawn(el) && el.textContent === "pane 11 · claude · ibricks41",
    ),
  }).toEqual({ aboveBubble: true, underTop: true, newest: true });
});

it("fades out while the overlay marks the Character menu open, taking no hits, and returns when it closes", async () => {
  const { surfaces, column } = build();
  await settle();
  const pill = column.querySelector(".yui-sigchip")!.getBoundingClientRect();
  const hit = () =>
    column.contains(document.elementFromPoint(pill.x + pill.width / 2, pill.y + pill.height / 2));
  const state = () => ({
    opacity: getComputedStyle(column).opacity,
    visibility: getComputedStyle(column).visibility,
    hit: hit(),
    targets: chipTargets(column).length,
  });
  const before = state();

  surfaces.el.setAttribute("data-menu-open", "");
  await settle();
  const open = state();
  surfaces.el.removeAttribute("data-menu-open");
  await settle();

  expect({ before, open, closed: state() }).toEqual({
    before: { opacity: "1", visibility: "visible", hit: true, targets: 6 },
    open: { opacity: "0", visibility: "hidden", hit: false, targets: 0 },
    closed: { opacity: "1", visibility: "visible", hit: true, targets: 6 },
  });
});

it("with no urgent chip and no row that fits over a bubble at its cap, the +N row alone sits at the column's top", async () => {
  await page.viewport(190, 200);
  const built = build({ urgent: false });
  const { column } = built;
  await showBubble(built);
  await settle();

  const rows = shown(column);
  expect([
    rows.map((el) => el.textContent),
    Math.round(rows[0]!.getBoundingClientRect().top),
  ]).toEqual([["+6"], 8]);
});

it("the grouped batched pill shows its +N in place of its cross", async () => {
  const { column } = build();
  await settle();

  const grouped = column.querySelector('.yui-sigchip[data-chip-count="3"]')!;
  expect([
    getComputedStyle(grouped.querySelector(".yui-sigchip__x")!).display,
    getComputedStyle(grouped.querySelector(".yui-sigchip__more")!).display,
  ]).toEqual(["none", "block"]);
});

const drawn = (el: Element | null): boolean => el !== null && el.getClientRects().length > 0;

/** What each chip draws: its title parts as drawn or not, and its count's text where one is drawn. */
function looks(column: HTMLElement) {
  const seen = (root: Element, ...selectors: string[]) =>
    selectors.map((s) => drawn(root.querySelector(s)));
  const count = (el: Element | null) => (drawn(el) ? el!.textContent : null);
  const urgent = column.querySelector(".yui-sigchip--urgent")!;
  const grouped = column.querySelector('.yui-sigchip[data-chip-count="3"]')!;
  const threads = column.querySelector(".yui-threadchip")!;
  const task = column.querySelector(".yui-deleg")!;
  const pill = [".yui-sigchip__dot", ".yui-sigchip__src", ".yui-sigchip__text"];
  return {
    urgent: seen(urgent, ...pill, ".yui-sigchip__x"),
    grouped: [
      ...seen(grouped, ...pill, ".yui-sigchip__more"),
      count(grouped.querySelector(".yui-floating-chip__count")),
    ],
    threads: [
      ...seen(threads, ".yui-icon", ".yui-floating-chip__label"),
      count(threads.querySelector(".yui-floating-chip__count")),
    ],
    task: [
      ...seen(task, ".yui-deleg__dot", ".yui-deleg__label"),
      count(task.querySelector(".yui-floating-chip__count")),
    ],
  };
}

it("in a 190x284 window every chip shows only its dot and count, inside the window", async () => {
  await page.viewport(190, 284);
  const { column } = build();
  await settle();

  const rights = shown(column).map((el) => el.getBoundingClientRect().right);
  expect({ ...looks(column), inside: rights.every((right) => right <= 190) }).toEqual({
    urgent: [true, false, false, false],
    grouped: [true, false, false, false, "3"],
    threads: [false, false, "2"],
    task: [true, false, "1"],
    inside: true,
  });
});

it("draws every row of the column as one 28px pill", async () => {
  const { column } = build();
  await settle();

  expect(
    [...column.querySelectorAll<HTMLElement>(".yui-floating-chip")]
      .filter(drawn)
      .map((chip) => Math.round(chip.getBoundingClientRect().height)),
  ).toEqual([28, 28, 28, 28, 28]);
});

it("in a 400x600 window every chip keeps its title", async () => {
  const { column } = build();
  await settle();

  expect(looks(column)).toEqual({
    urgent: [true, true, true, true],
    grouped: [true, true, true, true, null],
    threads: [true, true, "2"],
    task: [true, true, null],
  });
});

it("for a left-handed character every chip keeps its title on screen left, 8px inside the window and 56px clear of her midline, and the sheet and the task list open 8px inside the window's left edge", async () => {
  const built = build();
  const hand = createDominantHandSettings();
  hand.setHand("left");
  disposers.push(wireChipColumnSide({ column: built.column, hand }));
  await settle();

  const boxes = shown(built.column).map((el) => el.getBoundingClientRect());
  expect({
    ...looks(built.column),
    left: Math.min(...boxes.map((box) => box.left)),
    inside: boxes.every((box) => box.right <= 144),
  }).toEqual({
    urgent: [true, true, true, true],
    grouped: [true, true, true, true, null],
    threads: [true, true, "2"],
    task: [true, true, null],
    left: 8,
    inside: true,
  });

  built.column.querySelector<HTMLElement>(".yui-deleg__chip")!.click();
  await settle();
  expect(
    Math.round(built.column.querySelector(".yui-deleg__list")!.getBoundingClientRect().left),
  ).toBe(8);

  await openSheet(built, { label: "build failed" });
  expect(Math.round(document.querySelector(".yui-sigdetails")!.getBoundingClientRect().left)).toBe(
    8,
  );
});

it("for a left-handed character the column ends 8px above the bubble's name plate, which hangs over the bubble under the chips", async () => {
  await page.viewport(400, 460);
  const built = build({ namePlate: true });
  const hand = createDominantHandSettings();
  hand.setHand("left");
  disposers.push(wireChipColumnSide({ column: built.column, hand }));
  await showBubble(built);
  await settle();
  const plate = built.surfaces.el.querySelector(".yui-plate")!;

  // The column may still ease up to its place when the bubble has settled.
  await expect
    .poll(() => Math.round(plate.getBoundingClientRect().top - columnBottom(built.column)))
    .toBe(8);
});

it("the column moves down to end 8px above the bubble once the name plate that hung over it hides", async () => {
  await page.viewport(400, 460);
  const built = build({ namePlate: true });
  const hand = createDominantHandSettings();
  hand.setHand("left");
  disposers.push(wireChipColumnSide({ column: built.column, hand }));
  await showBubble(built);
  await settle();
  const bubble = built.surfaces.el.querySelector(".yui-bubble")!;

  built.surfaces.el.querySelector<HTMLElement>(".yui-plate")!.hidden = true;

  await expect
    .poll(() => Math.round(bubble.getBoundingClientRect().top - columnBottom(built.column)))
    .toBe(8);
});

it("in a 190x284 window a held-press fold keeps the grouped row's count apart from its dot", async () => {
  await page.viewport(190, 284);
  const { column, collapsed } = build();
  collapsed.setCollapsed(true);
  await settle();

  const grouped = column.querySelector('.yui-sigchip[data-chip-count="3"]')!;
  const dot = grouped.querySelector(".yui-sigchip__dot")!.getBoundingClientRect();
  const count = grouped.querySelector(".yui-floating-chip__count")!;
  expect([count.textContent, Math.round(count.getBoundingClientRect().left - dot.right)]).toEqual([
    "3",
    6,
  ]);
});

it("an expanded batched list carried into a 190x600 window keeps an icon-only Collapse pill that closes it", async () => {
  const { column } = build();
  await settle();
  column.querySelector<HTMLElement>(".yui-sigchip > .yui-sigchip__more")!.click();
  await page.viewport(190, 600);
  await settle();

  const collapse = column.querySelector<HTMLElement>(".yui-sigchips__group > .yui-sigchip__more")!;
  const narrow = {
    drawn: drawn(collapse),
    name: collapse.getAttribute("aria-label"),
    glyph: getComputedStyle(collapse, "::before").content,
    inside: collapse.getBoundingClientRect().right <= 190,
  };
  collapse.click();

  expect({ narrow, closed: column.querySelector(".yui-sigchips__list") }).toEqual({
    narrow: { drawn: true, name: "Collapse", glyph: '"\u2212"', inside: true },
    closed: null,
  });
});

it("in a 190x284 window the task chip draws its dot then its count in a pill as tall as a signal pill", async () => {
  await page.viewport(190, 284);
  const { column } = build();
  await settle();

  const chip = column.querySelector(".yui-deleg__chip")!.getBoundingClientRect();
  const dot = column.querySelector(".yui-deleg__dot")!.getBoundingClientRect();
  const count = column
    .querySelector(".yui-deleg .yui-floating-chip__count")!
    .getBoundingClientRect();
  const pill = column.querySelector(".yui-sigchip")!.getBoundingClientRect();
  expect({
    countAfterDot: count.left >= dot.right,
    countInside: count.top >= chip.top && count.bottom <= chip.bottom && count.right <= chip.right,
    height: [Math.round(chip.height), Math.round(pill.height)],
  }).toEqual({ countAfterDot: true, countInside: true, height: [28, 28] });
});

/** The open details sheet's top and bottom, rounded to the pixel. */
function sheetEdges(): { top: number; bottom: number } {
  const { top, bottom } = document.querySelector(".yui-sigdetails")!.getBoundingClientRect();
  return { top: Math.round(top), bottom: Math.round(bottom) };
}

const TALL = "a long label ".repeat(120);

/** Adds `count` urgent signals labelled `label` and opens the last one's details sheet. */
async function openSheet(
  { column, model }: Built,
  { label, count = 1 }: { label: string; count?: number },
): Promise<void> {
  for (let n = 6; n < 6 + count; n++) {
    model.add({
      envelope: {
        source: `ci${n}`,
        event_type: "ci.failed",
        label,
        delivery: "urgent",
        event_id: `e${n}`,
        occurred_at: 1,
      },
      items: [],
    });
  }
  await settle();
  const last = `ci${5 + count}`;
  [...column.querySelectorAll<HTMLElement>(".yui-sigchip__open")]
    .find((open) => open.textContent?.includes(last))!
    .click();
  await settle();
}

it("a details sheet taller than the window stays inside it when a bubble moves the column up", async () => {
  const built = build();
  await openSheet(built, { label: TALL });

  await showBubble(built);
  await settle();

  expect(sheetEdges()).toEqual({ top: 8, bottom: 592 });
});

it("a details sheet opened over a bubble stays inside the window when the bubble hides", async () => {
  const built = build();
  await showBubble(built);
  await settle();
  await openSheet(built, { label: TALL });

  built.surfaces.hideSpeech();
  await settle();

  expect(sheetEdges()).toEqual({ top: 8, bottom: 592 });
});

it("a lifted details sheet opened over a bubble stays inside the window when the bubble hides", async () => {
  const built = build();
  await showBubble(built);
  await settle();
  await openSheet(built, { label: "short", count: 5 });

  built.surfaces.hideSpeech();
  await settle();

  const { top, bottom } = sheetEdges();
  expect({ top: top >= 8, bottom: bottom <= 592 }, `sheet at ${top}/${bottom}`).toEqual({
    top: true,
    bottom: true,
  });
});

it("a lifted details sheet stays inside the window when its raw data unfolds", async () => {
  const built = build();
  await openSheet(built, { label: "short", count: 5 });

  document.querySelector<HTMLElement>(".yui-sigdetails summary")!.click();
  await settle();

  expect(sheetEdges().bottom).toBe(592);
});

it("a details sheet holds still while the column slides down as the bubble hides", async () => {
  // The character window's capped bubble reaches the column only in a window shorter than 400x600.
  await page.viewport(400, 460);
  const built = build();
  await showBubble(built);
  await settle();
  await openSheet(built, { label: TALL });

  built.surfaces.hideSpeech();
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  // A tenth in: the column's ease-out curve has run about half its move.
  for (const animation of document.getAnimations()) {
    animation.pause();
    animation.currentTime = Number(animation.effect?.getTiming().duration) / 10;
  }
  const { column } = built;
  const sliding = shiftOf(getComputedStyle(column).transform) !== shiftOf(column.style.transform);

  expect({ sliding, ...sheetEdges() }).toEqual({ sliding: true, top: 8, bottom: 452 });
});

it("aligns the Ask and Artifact chips to the centered composer column in 600x600, passes empty-slot clicks through, and keeps both chips clickable inside the window", async () => {
  await page.viewport(600, 600);
  const [{ createAskChip }, { createArtifactChip }] = await Promise.all([
    import("../../features/ask/ui/chip/ask-chip"),
    import("../../features/artifacts/ui/chip/artifact-chip"),
  ]);
  const { surfaces, column } = build();
  surfaces.summonInput();
  const slot = surfaces.askChipSlot;
  let side: "left" | "right" = "right";
  let open = true;
  let shownClicks = 0;
  let reopenClicks = 0;
  const shownListeners = new Set<(shown: boolean) => void>();
  const askChip = createAskChip({
    mount: slot,
    window: {
      send() {},
      show() {
        shownClicks += 1;
        open = true;
      },
      isOpen: () => open,
      side: () => side,
      onShown(cb) {
        shownListeners.add(cb);
        return () => shownListeners.delete(cb);
      },
    },
    name: () => "Yui",
  });
  const artifactChip = createArtifactChip({
    mount: slot,
    onReopen() {
      reopenClicks += 1;
    },
    onDismiss() {},
  });
  disposers.push(askChip.dispose, artifactChip.dispose);

  askChip.setFrames([
    {
      type: "ask",
      ask: {
        ask_id: "a1",
        questions: [{ id: "q1", prompt: "Proceed?", choices: [], text: true }],
      },
    },
  ]);
  // Report window shown on right, then hidden via Later so clicking the Ask chip calls show().
  for (const cb of shownListeners) cb(true);
  for (const cb of shownListeners) cb(false);
  artifactChip.setState({ last: { id: "art1", title: "Daily report" }, open: false });
  await settle();

  const input = surfaces.el.querySelector<HTMLElement>(".yui-input")!;
  const inputStyle = getComputedStyle(input);
  const inputRect = input.getBoundingClientRect();
  const inputInnerLeft =
    inputRect.left +
    Number.parseFloat(inputStyle.borderLeftWidth) +
    Number.parseFloat(inputStyle.paddingLeft);
  const inputInnerRight =
    inputRect.right -
    Number.parseFloat(inputStyle.borderRightWidth) -
    Number.parseFloat(inputStyle.paddingRight);

  const askEl = slot.querySelector<HTMLElement>(".yui-askchip")!;
  const artifactEl = slot.querySelector<HTMLElement>(".yui-artifact-chip")!;
  const artifactOpenBtn = slot.querySelector<HTMLElement>(".yui-artifact-chip__open")!;
  const slotRect = slot.getBoundingClientRect();
  const rightAskRect = askEl.getBoundingClientRect();
  const rightArtifactRect = artifactEl.getBoundingClientRect();
  const rightMostEdge = Math.max(rightAskRect.right, rightArtifactRect.right);

  // Right-aligned by default: slot and rightmost chip align with the centered composer column.
  expect(Math.abs(slotRect.left - inputInnerLeft)).toBeLessThanOrEqual(1);
  expect(Math.abs(slotRect.right - inputInnerRight)).toBeLessThanOrEqual(1);
  expect(Math.abs(rightMostEdge - inputInnerRight)).toBeLessThanOrEqual(1);

  // Empty space on the left of the slot passes pointer events through to the stage behind it.
  expect(getComputedStyle(slot).pointerEvents).toBe("none");
  const emptyLeftHit = document.elementFromPoint(
    slotRect.left + 8,
    slotRect.top + slotRect.height / 2,
  );
  expect(slot.contains(emptyLeftHit)).toBe(false);

  // Both chips sit inside the 600x600 window, do not overlap, and handle clicks together.
  for (const rect of [rightAskRect, rightArtifactRect]) {
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(600);
    expect(rect.top).toBeGreaterThanOrEqual(0);
    expect(rect.bottom).toBeLessThanOrEqual(600);
  }
  expect(
    rightAskRect.right <= rightArtifactRect.left || rightArtifactRect.right <= rightAskRect.left,
  ).toBe(true);

  const askHit = document.elementFromPoint(
    rightAskRect.left + rightAskRect.width / 2,
    rightAskRect.top + rightAskRect.height / 2,
  );
  const artifactOpenRect = artifactOpenBtn.getBoundingClientRect();
  const artifactHit = document.elementFromPoint(
    artifactOpenRect.left + artifactOpenRect.width / 2,
    artifactOpenRect.top + artifactOpenRect.height / 2,
  );
  expect(askEl.contains(askHit)).toBe(true);
  expect(artifactEl.contains(artifactHit)).toBe(true);
  askEl.click();
  artifactOpenBtn.click();
  expect([shownClicks, reopenClicks]).toEqual([1, 1]);

  // Switch Ask window side to left: leftmost chip aligns with the composer column's left edge.
  side = "left";
  for (const cb of shownListeners) cb(true);
  await settle();

  const leftAskRect = askEl.getBoundingClientRect();
  const leftArtifactRect = artifactEl.getBoundingClientRect();
  const leftMostEdge = Math.min(leftAskRect.left, leftArtifactRect.left);
  expect(askEl.dataset.side).toBe("left");
  expect(Math.abs(leftMostEdge - inputInnerLeft)).toBeLessThanOrEqual(1);
  const emptyRightHit = document.elementFromPoint(
    slotRect.right - 8,
    slotRect.top + slotRect.height / 2,
  );
  expect(slot.contains(emptyRightHit)).toBe(false);

  // Chip column rows also remain inside the 600x600 window.
  for (const row of shown(column)) {
    const rect = row.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(600);
  }
});
