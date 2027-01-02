// @vitest-environment jsdom
/** plugin-request-card.test.tsx — the Plugin request card in the Ask window: what it reads in which order, and the key the user types. */

import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PluginRequestFrame } from "../../../../io/chat/tools/run/plugin-request-frame";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import { setLocale } from "../../../../ui/i18n";
import { buildAskWindow, disposeAskWindows } from "../window/ask-window-test-helpers";

const frame: PluginRequestFrame = {
  type: "plugin_request",
  request_id: "r1",
  name: "Yui",
  kind: "add",
  expected_generation: null,
  expires_at: 60_000,
  plugin: {
    id: "github-prs",
    description: "Watches pull requests.",
    servers: [{ name: "github", command: "node server.mjs", was: null }],
    files: [],
    env: [],
    secrets: [{ name: "GITHUB_TOKEN", saved: false }],
    skills: [],
  },
};

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("en");
});
afterEach(() => {
  disposeAskWindows();
  vi.useRealTimers();
});

const ASK: AskFrame = {
  type: "ask",
  ask: {
    ask_id: "a1",
    questions: [{ id: "q1", prompt: "Save where?", choices: [], text: true }],
  },
  expires_at: 300_000,
};

/** The window showing `frames`, with the Plugin request's key field and a way to type into it. */
function withKey(frames: AskWindowFrame[] = [frame]) {
  const w = buildAskWindow(frames);
  const screen = within(w.mount);
  const key = () => screen.getByLabelText<HTMLInputElement>("GITHUB_TOKEN");
  const type = (value: string) => act(() => void fireEvent.input(key(), { target: { value } }));
  return { ...w, screen, key, type };
}

it("sends the typed key on Allow after the time left ticks", () => {
  const w = withKey();
  w.type("ghp_1");
  w.advance(1_000);
  const variant = (name: string) =>
    w.screen.getByRole<HTMLButtonElement>("button", { name }).dataset.variant;
  expect([variant("Deny"), variant("Allow")]).toEqual(["soft", "outline"]);
  w.click(w.screen.getByRole("button", { name: "Allow" }));
  expect(w.answers.mock.calls).toEqual([
    [{ type: "plugin_request", request_id: "r1", allow: true, secrets: { GITHUB_TOKEN: "ghp_1" } }],
  ]);
});

it("keeps the typed key while the user pages away and back", () => {
  const w = withKey([frame, ASK]);
  w.type("ghp_1");
  w.click(w.screen.getByRole("button", { name: "Next request" }));
  w.click(w.screen.getByRole("button", { name: "Previous request" }));
  expect(w.key().value).toBe("ghp_1");
});

it("empties the key field when its card leaves", () => {
  const w = withKey([frame, ASK]);
  const field = w.key();
  w.type("ghp_1");
  w.set([ASK]);
  expect([field.isConnected, field.value]).toEqual([false, ""]);
});

it("reads as the risk, the plugin's facts, the key and what is missing, then Deny and Allow", () => {
  const w = withKey();
  expect(w.card()?.textContent).toBe(
    [
      "Runs a program on this computer. It can read your files and use the internet.",
      "github-prs",
      "“Watches pull requests.”",
      "Launch command",
      "node server.mjs",
      "Files",
      "None",
      "Env",
      "None",
      "Skills",
      "None",
      "Written by Yui",
      "GITHUB_TOKEN",
      "Saved on this computer and given only to this plugin. What the plugin returns can reach Yui.",
      "Enter the GITHUB_TOKEN value first",
      "Deny",
      "Allow",
    ].join(""),
  );
});

it("draws the warn and key icons on the risk line and a key label", () => {
  const w = withKey();
  const icon = (selector: string) =>
    w.mount.querySelector(`${selector} [data-icon]`)?.getAttribute("data-icon") ?? null;
  expect([icon(".yui-ask-card__risk"), icon(".yui-plugin-card__key")]).toEqual(["warn", "key"]);
});

it("quotes the why on one line under the facts box, keeping the description inside it", () => {
  const w = buildAskWindow([{ ...frame, why: "So I can\nread your notes." }]);
  const fact = w.card()!.querySelector(".yui-ask-card__fact")!;
  expect(fact.querySelector(".yui-settings-card__why")?.textContent).toBe(
    "“Watches pull requests.”",
  );
  const why = fact.nextElementSibling;
  expect(why?.tagName).toBe("P");
  expect([why?.className, why?.textContent]).toEqual([
    "yui-settings-card__why",
    "“So I can read your notes.”",
  ]);
});

it("caps the why at 200 code points", () => {
  const w = buildAskWindow([{ ...frame, why: "a".repeat(300) }]);
  const fact = w.card()!.querySelector(".yui-ask-card__fact")!;
  expect(fact.nextElementSibling?.textContent).toBe(`“${"a".repeat(200)}”`);
});

it("shows no why when the frame has none", () => {
  const w = buildAskWindow([frame]);
  const why = w.card()!.querySelectorAll(".yui-settings-card__why");
  expect(why).toHaveLength(1);
  expect(why[0]!.closest(".yui-ask-card__fact")).not.toBeNull();
});

it("shows a failure's first line, and the rest on a click", () => {
  const w = buildAskWindow([
    { ...frame, phase: "failed", expires_at: undefined, reason: "spawn npx ENOENT\n  at onexit" },
  ]);
  const text = () => w.card()?.textContent;
  const closed = text();
  w.click(w.button("Show details"));
  expect([closed, text()]).toEqual([
    "Couldn't start the pluginspawn npx ENOENTShow detailsCopy errorClose",
    "Couldn't start the pluginspawn npx ENOENTShow details  at onexitCopy errorClose",
  ]);
});

it("shows a start_timeout failure's ask sentence, reveals the reason behind Details, and copies the reason", async () => {
  const writes: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void writes.push(text) },
  });
  const reason = "github initialize: timed out after 30000 ms";
  const w = buildAskWindow([
    { ...frame, phase: "failed", expires_at: undefined, reason, code: "start_timeout" },
  ]);
  const scope = within(w.card()!);

  expect(
    scope.queryByText(
      "The plugin's server didn't start in time. You can start it again in Settings › Connection › Plugins.",
    ),
  ).not.toBeNull();
  expect(scope.queryByText(reason)).toBeNull();

  w.click(w.button("Details"));
  expect(scope.getByText(reason).textContent).toBe(reason);
  expect(scope.getAllByRole("button", { name: "Copy error" })).toHaveLength(1);

  await act(async () => {
    fireEvent.click(scope.getByRole("button", { name: "Copy error" }));
  });
  expect(writes).toEqual([reason]);
});
