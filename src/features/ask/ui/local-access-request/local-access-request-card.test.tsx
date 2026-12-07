// @vitest-environment jsdom
/** local-access-request-card.test.tsx — the Local access request card in the Ask window: folder/exec layouts, hostile text safety, collapsible note, and state persistence. */

import { act } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LocalAccessRequestFrame } from "../../../../contract/local-access";
import { setLocale } from "../../../../ui/i18n";
import { buildAskWindow, disposeAskWindows } from "../window/ask-window-test-helpers";

const HOSTILE = "<img src=x onerror=alert(1)>";

const frame = (over: Partial<LocalAccessRequestFrame> = {}): LocalAccessRequestFrame => ({
  type: "local_access_request",
  request_id: "la1",
  name: "Yui",
  kind: "folder_write",
  folder_path: "~/Desktop/docs",
  why: "Fixing the three typos in notes.md.",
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

function build(initial?: LocalAccessRequestFrame) {
  const w = buildAskWindow(initial ? [initial] : []);
  return {
    ...w,
    show: (f: LocalAccessRequestFrame) => w.set([f]),
    openNote: () => w.click(w.button("Add a note")),
    enter: (init: KeyboardEventInit = {}) => {
      const el = w.field();
      if (!el) return;
      const e = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        ...init,
      });
      if (init.keyCode !== undefined) Object.defineProperty(e, "keyCode", { value: init.keyCode });
      act(() => void el.dispatchEvent(e));
    },
  };
}

it.each([
  [
    "folder_read",
    frame({ kind: "folder_read", why: "Checking the launch checklist." }),
    {
      title: "Yui wants to read files",
      ariaLabel: "Folder access request waiting for your answer",
      path: "~/Desktop/docs",
      scope: "Read files in this folder for this session",
      why: "“Checking the launch checklist.”",
      foot: "Take back any time in Settings › Permissions.",
    },
  ],
  [
    "folder_write",
    frame({ kind: "folder_write", why: "Fixing the three typos in notes.md." }),
    {
      title: "Yui wants to edit files",
      ariaLabel: "Folder access request waiting for your answer",
      path: "~/Desktop/docs",
      scope: "Read and edit files in this folder for this session",
      why: "“Fixing the three typos in notes.md.”",
      foot: "Take back any time in Settings › Permissions.",
    },
  ],
])("renders %s card with non-mono folder path, scope, why and footer", (_kind, f, expected) => {
  const c = build(f);
  const pathEl = c.card()?.querySelector(".yui-local-card__path");
  expect({
    title: c.title()?.textContent,
    ariaLabel: c.card()?.getAttribute("aria-label"),
    path: pathEl?.textContent,
    pathTag: pathEl?.tagName,
    hasCode: c.card()?.querySelector("code") !== null,
    scope: c.card()?.querySelector(".yui-settings-card__change")?.textContent,
    why: c.card()?.querySelector(".yui-settings-card__why")?.textContent,
    foot: c.card()?.querySelector(".yui-settings-card__shared")?.textContent,
  }).toEqual({
    title: expected.title,
    ariaLabel: expected.ariaLabel,
    path: expected.path,
    pathTag: "SPAN",
    hasCode: false,
    scope: expected.scope,
    why: expected.why,
    foot: expected.foot,
  });
});

it("renders exec card with mono command, non-mono starting folder, honest non-sandbox copy and optional why omitted", () => {
  const c = build(
    frame({
      kind: "exec",
      folder_path: "~/Desktop/app",
      command: "pnpm vitest run --project unit",
      why: undefined,
    }),
  );
  const cmdEl = c.card()?.querySelector(".yui-local-card__cmd");
  const cwdEl = c.card()?.querySelector(".yui-local-card__cwd");
  expect({
    title: c.title()?.textContent,
    ariaLabel: c.card()?.getAttribute("aria-label"),
    cmd: cmdEl?.textContent,
    cmdTag: cmdEl?.tagName,
    cwd: cwdEl?.textContent,
    cwdTag: cwdEl?.tagName,
    scope: c.card()?.querySelector(".yui-settings-card__change")?.textContent,
    why: c.card()?.querySelector(".yui-settings-card__why"),
    foot: c.card()?.querySelector(".yui-settings-card__shared")?.textContent,
  }).toEqual({
    title: "Yui wants to run commands",
    ariaLabel: "Command request waiting for your answer",
    cmd: "pnpm vitest run --project unit",
    cmdTag: "CODE",
    cwd: "in ~/Desktop/app",
    cwdTag: "SPAN",
    scope:
      "Allows Yui to run non-interactive commands for this session. Runs with your account's full OS access.",
    why: null,
    foot: "Commands can reach other files and the network. Take back in Settings › Permissions.",
  });
});

it.each([
  ["name", frame({ name: HOSTILE }), `${HOSTILE} wants to edit files`],
  ["folder_path", frame({ folder_path: HOSTILE }), HOSTILE],
  ["command", frame({ kind: "exec", command: HOSTILE }), HOSTILE],
  ["why", frame({ why: HOSTILE }), `“${HOSTILE}”`],
])("prints hostile %s as plain text and creates no element from it", (_field, f, expected) => {
  const c = build(f);
  const allText = [c.title()?.textContent ?? "", c.card()?.textContent ?? ""].join("\n");
  expect(allText).toContain(expected);
  expect(c.mount.querySelector("img")).toBeNull();
});

it("opens a focused note with Add a note, sends Deny on Enter, and sends Allow with note on click", () => {
  const c = build(frame());
  expect(c.field()).toBeNull();
  c.openNote();
  expect([
    document.activeElement === c.field(),
    c.button("Add a note"),
    c.card()?.querySelector(".yui-settings-card__hint")?.textContent,
  ]).toEqual([true, null, "Enter sends Deny, Shift+Enter starts a new line"]);

  c.type("  Run only render-turn.test.ts  ");
  c.enter();
  expect(c.answers).toHaveBeenLastCalledWith({
    type: "local_access_request",
    request_id: "la1",
    allow: false,
    note: "Run only render-turn.test.ts",
  });

  c.click(c.button("Allow"));
  expect(c.answers).toHaveBeenLastCalledWith({
    type: "local_access_request",
    request_id: "la1",
    allow: true,
    note: "Run only render-turn.test.ts",
  });
});

it.each([
  { isComposing: true },
  { keyCode: 229 },
  { shiftKey: true },
])("sends nothing on Enter in the note with %j", (init) => {
  const c = build(frame());
  c.openNote();
  c.type("keep typing");
  c.enter(init);
  expect([c.answers.mock.calls, c.field()?.value]).toEqual([[], "keep typing"]);
});

it("cuts a pasted note to 200 code points, counting each emoji as one", () => {
  const c = build(frame());
  c.openNote();
  c.type("😀".repeat(201));
  expect([...(c.field()?.value ?? "")].length).toBe(200);
});

it("keeps the open note for the same request_id and starts fresh for a new request_id", () => {
  const c = build(frame());
  c.openNote();
  c.type("only once");
  const field = c.field();

  c.show(frame({ expires_at: 30_000 }));
  expect([c.field() === field, field?.value]).toEqual([true, "only once"]);

  c.show(frame({ request_id: "la2" }));
  expect(c.field()).toBeNull();
});
