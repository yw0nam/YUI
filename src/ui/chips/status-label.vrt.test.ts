// Wrapped 429 rate-limit notice on the status label, measured with real stylesheets in WebKit at 400x600.
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../styles.css";
import { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import { setLocale } from "../i18n";
import { createStatusLabel } from "./status-label";
import { createTurnNotice } from "./turn-notice";
import { createVoiceInputStatus } from "./voice-input-status";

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

async function settle(): Promise<void> {
  await document.fonts.ready;
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
}

it.each([
  ["bare typed notice", false],
  ["with capture active", true],
] as const)("wraps the 429 Stop starting notice cleanly in a 400px window (%s)", async (_name, capture) => {
  const mount = document.querySelector<HTMLElement>(".yui-root")!;
  const settings = createScreenshotSettings();
  settings.setEnabled(capture);
  const voice = createVoiceInputStatus();
  const notice = createTurnNotice();
  const statusLabel = createStatusLabel({
    mount,
    settings,
    voice,
    notice,
    onOpenSettings() {},
  });
  disposers.push(
    () => statusLabel.dispose(),
    () => notice.dispose(),
  );

  notice.show({
    message: "Usage limit reached · try again later",
    action: { label: "Stop starting conversations", onClick() {} },
    wrap: true,
  });
  await settle();

  const root = statusLabel.el;
  const label = root.querySelector<HTMLElement>(".yui-status__label")!;
  const action = root.querySelector<HTMLElement>(".yui-status__action")!;
  const rootRect = root.getBoundingClientRect();
  const labelRect = label.getBoundingClientRect();
  const actionRect = action.getBoundingClientRect();

  expect(root.dataset.wrap).toBe("true");
  expect(rootRect.left).toBeGreaterThanOrEqual(0);
  expect(rootRect.right).toBeLessThanOrEqual(400);
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  expect(rootRect.height).toBeGreaterThan(32);
  expect(actionRect.top).toBeGreaterThanOrEqual(labelRect.bottom - 4);
  expect(actionRect.right).toBeLessThanOrEqual(rootRect.right);
  expect(rootRect.right - actionRect.right).toBeLessThanOrEqual(24);
  expect(actionRect.left).toBeGreaterThan(labelRect.left);
});
