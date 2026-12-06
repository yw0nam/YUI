// An urgent group of signal chips in the real chip column, measured with the real stylesheets in WebKit.
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../styles.css";
import { createDelegationChipSettings } from "../../../settings/panels/delegation-chip-settings";
import { setLocale } from "../../../ui/i18n";
import { createSurfaces } from "../../../ui/surfaces/surfaces";
import { noTool } from "../../../ui/surfaces/test-helpers";
import { createSignalChips } from "./signal-chips";
import { createSignalChipsModel } from "./signal-chips-model";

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

/** Two signals in the chip column, by default two blocked herdr panes. */
function build(
  signals: { source: string; delivery: "urgent" | "batched" }[] = [
    { source: "herdr", delivery: "urgent" },
    { source: "herdr", delivery: "urgent" },
  ],
): HTMLElement {
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    keepBubbleUntilDismissed: () => true,
    onAllShown() {},
  });
  const model = createSignalChipsModel({
    history: { records: () => [], subscribe: () => () => {} },
  });
  const chips = createSignalChips({
    mount: surfaces.chipColumn,
    model,
    collapsed: createDelegationChipSettings(),
  });
  signals.forEach(({ source, delivery }, index) => {
    const n = index + 1;
    model.add({
      envelope: {
        source,
        event_type: "agent_blocked",
        label: `pane ${n}`,
        delivery,
        event_id: `p${n}`,
        occurred_at: 1,
      },
      items: [],
    });
  });
  disposers.push(surfaces.dispose, chips.dispose);
  return surfaces.chipColumn;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
}

const listed = (column: HTMLElement) => [
  ...column.querySelectorAll<HTMLElement>(".yui-sigchips__list .yui-sigchip"),
];

it("an unfolded group draws its source on its first row only, and every row's name keeps it", async () => {
  const column = build();
  await settle();
  column.querySelector<HTMLElement>(".yui-sigchip__more")?.click();
  await settle();

  expect(
    listed(column).map((pill) => [
      pill.querySelector(".yui-sigchip__src")!.getClientRects().length > 0,
      pill.querySelector(".yui-sigchip__open")!.getAttribute("aria-label"),
    ]),
  ).toEqual([
    [true, "Urgent signal from herdr: pane 2"],
    [false, "Urgent signal from herdr: pane 1"],
  ]);
});

it("an unfolded batched row draws every row's source", async () => {
  const column = build([
    { source: "herdr", delivery: "batched" },
    { source: "github", delivery: "batched" },
  ]);
  await settle();
  column.querySelector<HTMLElement>(".yui-sigchip__more")?.click();
  await settle();

  expect(
    listed(column).map(
      (pill) => pill.querySelector(".yui-sigchip__src")!.getClientRects().length > 0,
    ),
  ).toEqual([true, true]);
});

it("in a 190x284 window a tap on the grouped pill unfolds its group instead of opening its details", async () => {
  await page.viewport(190, 284);
  const column = build();
  await settle();

  column.querySelector<HTMLElement>(".yui-sigchip__open")!.click();
  await settle();

  expect({
    listed: listed(column).length,
    sheet: column.querySelector(".yui-sigdetails"),
  }).toEqual({ listed: 2, sheet: null });
});
