// A switched-off source group's fold, measured with the real stylesheets in WebKit: dim, yet editable.
import { beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../styles.css";
import "./settings-window.css";
import { createAgentNotifySettings } from "../../../settings/backend/agent-notify-settings";
import { createFlagSettings } from "../../../settings/persisted-store";
import { createThreadReactionThresholdsSettings } from "../../../settings/threads/thread-reaction-thresholds-settings";
import { setLocale } from "../../../ui/i18n";
import { createQuickControls } from "./quick-controls";
import { defaultQcArgs } from "./test-helpers";

beforeEach(async () => {
  setLocale("en");
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  await page.viewport(760, 680);
});

function build(extra: Partial<Parameters<typeof createQuickControls>[0]>) {
  const qc = createQuickControls({
    ...defaultQcArgs(document.querySelector<HTMLElement>("#app")!),
    ...extra,
  });
  qc.open({ page: "talk" });
  return qc;
}

// The opacity a row shows within its page: the product up to the page panel (the panel's own fade-in is left out).
function shownOpacity(el: Element): number {
  let opacity = 1;
  for (let e: Element | null = el; e && !e.matches(".yui-tabpanel"); e = e.parentElement) {
    opacity *= Number(getComputedStyle(e).opacity);
  }
  return opacity;
}

it("takes a click on a field in a switched-off group's fold", () => {
  const qc = build({ agentNotifySettings: createAgentNotifySettings() });
  const input = qc.el.querySelector<HTMLInputElement>("#yui-agent-port")!;
  for (const fold of qc.el.querySelectorAll<HTMLDetailsElement>("#yui-panel-talk details"))
    fold.open = true;
  input.scrollIntoView({ block: "center" });

  const box = input.getBoundingClientRect();
  expect(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)).toBe(input);
  qc.dispose();
});

it.each([
  ["Thread reactions off and External signals on", false, true, [0.5, 1]],
  ["External signals off and Thread reactions on", true, false, [1, 0.5]],
] as const)("sets each row's dimming by its own source's fold: %s", (_name, threadReactionsOn, agentNotifyOn, [
  thresholdsOpacity,
  portOpacity,
]) => {
  const agentNotifySettings = createAgentNotifySettings();
  agentNotifySettings.setEnabled(agentNotifyOn);
  const qc = build({
    agentNotifySettings,
    threadReactionsSettings: createFlagSettings(threadReactionsOn),
    threadReactionThresholdsSettings: createThreadReactionThresholdsSettings(),
  });
  for (const fold of qc.el.querySelectorAll<HTMLDetailsElement>("#yui-panel-talk details"))
    fold.open = true;
  const count = qc.el.querySelector(".yui-reaction-thresholds-count-seg");
  const port = qc.el.querySelector("#yui-agent-port");
  expect(count).not.toBeNull();
  expect(port).not.toBeNull();
  if (!count || !port) return;

  expect([
    shownOpacity(count.closest(".yui-row")!),
    shownOpacity(port.closest(".yui-row")!),
  ]).toEqual([thresholdsOpacity, portOpacity]);
  qc.dispose();
});
