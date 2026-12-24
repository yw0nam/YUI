// @vitest-environment jsdom
/** settings-request-card.test.tsx — the Settings request card in the Ask window: agent text as plain text, the time left, and what a re-send keeps. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SettingsRequestFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import type { SettingsChange } from "../../../../settings/agent-access/document";
import { setLocale } from "../../../../ui/i18n";
import { buildAskWindow, disposeAskWindows } from "../window/ask-window-test-helpers";

const SCREENSHOT: SettingsChange = {
  path: "privacy.screenshot",
  labelKey: "screenshot.label",
  from: false,
  to: true,
};
const REQUESTS: SettingsChange = {
  path: "privacy.screen_requests",
  labelKey: "screenshot.request_label",
  from: false,
  to: true,
};
const HOSTILE = "<img src=x onerror=alert(1)>";

const frame = (over: Partial<SettingsRequestFrame> = {}): SettingsRequestFrame => ({
  type: "settings_request",
  request_id: "r1",
  name: "Rin",
  changes: [SCREENSHOT, REQUESTS],
  expires_at: 60_000,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("en");
});
afterEach(() => {
  disposeAskWindows();
  vi.useRealTimers();
});

function build() {
  const w = buildAskWindow();
  return {
    ...w,
    show: (f: SettingsRequestFrame) => w.set([f]),
    /** The head's title, then the card's lines; they carry no role, so they are read as the card's paragraphs and labels. */
    texts: () =>
      [w.title(), ...(w.card()?.querySelectorAll("p, label") ?? [])].map((el) => el?.textContent),
    boxes: () => w.screen.queryAllByRole<HTMLInputElement>("checkbox"),
    openNote: () => w.click(w.button("Add a note")),
  };
}

it.each([
  ["name", frame({ name: HOSTILE, changes: [SCREENSHOT] }), `${HOSTILE} wants to change settings`],
  ["why", frame({ changes: [SCREENSHOT], why: HOSTILE }), `“${HOSTILE}”`],
  ["label", frame({ changes: [{ ...SCREENSHOT, labelKey: HOSTILE }] }), `${HOSTILE} (off → on)`],
  [
    "value",
    frame({
      changes: [{ path: "x.unknown", labelKey: "screenshot.label", from: "a", to: HOSTILE }],
    }),
    `Send my screen with every message (a → ${HOSTILE})`,
  ],
])("prints a hostile %s as plain text and creates no element from it", (_field, value, line) => {
  const c = build();
  c.show(value);
  expect(c.texts()).toContain(line);
  expect(c.mount.querySelector("img")).toBeNull();
});

it.each([
  ["first\nsecond", "first second"],
  ["third fourth", "third fourth"],
])("prints the name %j on one line as %j", (name, text) => {
  const c = build();
  c.show(frame({ name, changes: [SCREENSHOT] }));
  expect(c.texts()[0]).toBe(`${text} wants to change settings`);
});

it("weights the answers: Deny soft and Allow outline", () => {
  const c = build();
  c.show(frame());
  const variant = (name: string) =>
    c.screen.getByRole<HTMLButtonElement>("button", { name }).dataset.variant;
  expect([variant("Deny"), variant("Allow")]).toEqual(["soft", "outline"]);
});

it("reads as the changes, why and every character, then Deny, Allow and Add a note", () => {
  const c = build();
  c.show(frame({ why: "To help with the screen" }));
  expect(c.card()?.textContent).toBe(
    [
      "Send my screen with every message (off → on)",
      "Let her look at my screen (off → on)",
      "“To help with the screen”",
      "Applies to every character",
      "Deny",
      "Allow",
      "Add a note",
    ].join(""),
  );
});

it("keeps the time left plain at 9,500 ms left", () => {
  const c = build();
  c.show(frame({ expires_at: 9_500 }));
  expect([c.timer()?.textContent, c.timer()?.classList.contains("is-low")]).toEqual([
    "0:10 left",
    false,
  ]);
});

it("turns the time left the danger color under 10 s", () => {
  const c = build();
  c.show(frame());
  c.advance(50_000);
  expect([c.timer()?.textContent, c.timer()?.classList.contains("is-low")]).toEqual([
    "0:10 left",
    false,
  ]);
  c.advance(1_000);
  expect([c.timer()?.textContent, c.timer()?.classList.contains("is-low")]).toEqual([
    "0:09 left",
    true,
  ]);
});

it("keeps the checks, the note and the field for the same request, and starts fresh for a new one", () => {
  const c = build();
  c.show(frame());
  c.click(c.boxes()[1]);
  c.openNote();
  c.type("only the bubble");
  const field = c.field();

  c.show(frame({ expires_at: 30_000 }));
  expect([c.boxes().map((b) => b.checked), c.field() === field, field?.value]).toEqual([
    [false, true],
    true,
    "only the bubble",
  ]);

  c.show(frame({ request_id: "r2" }));
  expect([c.boxes().map((b) => b.checked), c.field()]).toEqual([[false, false], null]);
});

it("tells the note field that Enter allows, only while a change is checked", () => {
  const c = build();
  c.show(frame());
  c.openNote();
  const described = () => {
    const id = c.field()?.getAttribute("aria-describedby");
    return id ? c.mount.querySelector(`[id="${id}"]`)?.textContent : null;
  };
  expect(described()).toBeNull();
  c.click(c.boxes()[0]);
  expect(described()).toBe("Enter allows the checked changes");
});

it("cuts a pasted note to 200 characters, counting each emoji as one", () => {
  const c = build();
  c.show(frame());
  c.openNote();
  c.type("😀".repeat(201));
  expect([...(c.field()?.value ?? "")].length).toBe(200);
});
