// @vitest-environment jsdom
/**
 * unified-main.test.ts — the unified chat window boots over the stored presets, follows the pet
 * windows' change signals, routes a message out over the bridge and tears down on unload.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  createSettingsBridge,
  type SettingsBridge,
  type UserTurnRouted,
} from "../io/bridge/settings-bridge";
import { setLocale } from "../ui/i18n";

let petBridge: SettingsBridge;

function seedStorage(): void {
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({
      active: "default",
      list: [
        { id: "default", name: "Default" },
        { id: "natsume", name: "Natsume" },
      ],
    }),
  );
  localStorage.setItem("yui.windows", JSON.stringify({ open: ["natsume"] }));
  localStorage.setItem(
    "yui.chat_transcript",
    JSON.stringify([{ role: "assistant", text: "Hello from default.", ts: 1_000 }]),
  );
  localStorage.setItem(
    "yui.natsume.chat_transcript",
    JSON.stringify([{ role: "assistant", text: "Hello from Natsume.", ts: 2_000 }]),
  );
}

async function boot(): Promise<void> {
  document.body.innerHTML = '<div id="app"></div>';
  await import("./unified-main");
  await vi.waitFor(() => expect(document.querySelector(".yui-uc__chip")).not.toBeNull());
}

const chipNames = () =>
  [...document.querySelectorAll(".yui-uc__chip-name")].map((el) => el.textContent as string);

beforeEach(() => {
  vi.resetModules();
  let rafId = 0;
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return ++rafId;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
  setLocale("en");
  localStorage.clear();
  seedStorage();
  petBridge = createSettingsBridge(undefined, { windowKind: "pet" });
});

afterEach(() => {
  petBridge.dispose();
  window.dispatchEvent(new Event("beforeunload"));
  document.body.innerHTML = "";
  localStorage.clear();
  vi.restoreAllMocks();
});

it("shows a chip for every open preset, then everyone", async () => {
  await boot();

  expect(chipNames()).toEqual(["Default", "Natsume", "everyone"]);
}, 15_000);

it("renames a chip when a pet window announces a settings change", async () => {
  await boot();
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({
      active: "default",
      list: [
        { id: "default", name: "Default" },
        { id: "natsume", name: "Natsu" },
      ],
    }),
  );

  petBridge.emitSettingsChanged();

  await vi.waitFor(() => expect(chipNames()).toContain("Natsu"));
});

/** Types `text` into the dock's input and sends it with Enter. */
function send(text: string): void {
  const field = document.querySelector<HTMLTextAreaElement>(".yui-uc__dock .yui-input__field")!;
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
}

it.each<[string, () => void, UserTurnRouted]>([
  ["a typed message", () => send("hi"), { sendId: expect.any(String), to: "natsume", text: "hi" }],
  [
    "main's spoken message, marked as spoken",
    () => petBridge.emitVoiceSegment({ text: "hi" }),
    { sendId: expect.any(String), to: "natsume", text: "hi", via: "voice" },
  ],
])("routes %s to the last speaker over the bridge", async (_, message, expected) => {
  const routed: UserTurnRouted[] = [];
  petBridge.onUserTurnRouted((e) => routed.push(e));
  await boot();

  message();

  await vi.waitFor(() => expect(routed).toEqual([expected]));
});

it("asks the pet windows to restate themselves, and draws the line a pet window streams", async () => {
  const asks = vi.fn();
  petBridge.onSpeechStreamAsk(asks);
  await boot();
  await vi.waitFor(() => expect(asks).toHaveBeenCalledOnce());

  petBridge.emitSpeechStream({ preset: "natsume", op: { op: "begin" } });
  petBridge.emitSpeechStream({ preset: "natsume", op: { op: "push", delta: "Running" } });

  await vi.waitFor(() =>
    expect(document.querySelector(".yui-bubble__text")?.textContent).toBe("Running"),
  );
});

const dockRunning = () =>
  document.querySelector(".yui-uc__dock .yui-input")?.classList.contains("is-running");

const natsumeBusy = (busy: boolean) =>
  petBridge.emitSpeechStream({ preset: "natsume", op: { op: "busy", busy } });

it.each<[string, (() => void) | null, () => void, { stops: number; running: boolean }]>([
  [
    "the stop button while a pet window streams sends the stop to every pet window and stays running until the pet window reports idle",
    () => natsumeBusy(true),
    () => document.querySelector<HTMLButtonElement>(".yui-uc__dock .yui-input__send")!.click(),
    { stops: 1, running: true },
  ],
  [
    "a speech onset while a send runs answers like the stop button",
    () => send("hi"),
    () => petBridge.emitSpeechOnset(),
    { stops: 1, running: false },
  ],
  [
    "a speech onset while idle sends no stop",
    null,
    () => petBridge.emitSpeechOnset(),
    { stops: 0, running: false },
  ],
  [
    "another window's stop ends the send without a stop of its own",
    () => send("hi"),
    () => petBridge.emitStopTurns(),
    { stops: 0, running: false },
  ],
])("%s", async (_, start, stop, expected) => {
  let stops = 0;
  petBridge.onStopTurns(() => stops++);
  const routed: string[] = [];
  petBridge.onUserTurnRouted((e) => routed.push(e.text));
  await boot();
  if (start) {
    start();
    await vi.waitFor(() => expect(dockRunning()).toBe(true));
  }

  stop();

  await vi.waitFor(() => expect({ stops, running: dockRunning() }).toEqual(expected));
  if (expected.stops === 0) {
    // The channel delivers in order: once an idle window routes a later voice segment, any stop it sent has arrived.
    petBridge.emitVoiceSegment({ text: "probe" });
    await vi.waitFor(() => expect(routed).toContain("probe"));
    expect(stops).toBe(0);
  }
  if (expected.running) {
    natsumeBusy(false);
    await vi.waitFor(() => expect(dockRunning()).toBe(false));
  }
});

it("stops following the signals after unload", async () => {
  await boot();
  window.dispatchEvent(new Event("beforeunload"));

  petBridge.emitSpeechStream({ preset: "natsume", op: { op: "begin" } });
  petBridge.emitSpeechStream({ preset: "natsume", op: { op: "push", delta: "After unload." } });
  await Promise.resolve();

  expect(document.querySelector(".yui-bubble__text")?.textContent ?? "").toBe("");
});

it("wires Backend commands and the reply close to the preset through the stream", async () => {
  const controls = vi.fn();
  petBridge.onSpeechStreamControl(controls);
  await boot();
  petBridge.emitSpeechStream({
    preset: "natsume",
    op: { op: "commands", commands: [{ name: "status", description: "Info", args: "" }] },
  });
  await vi.waitFor(() => expect(document.querySelectorAll(".yui-uc__chip")).toHaveLength(3));
  document.querySelectorAll<HTMLElement>(".yui-uc__chip")[1]!.click();
  const field = document.querySelector<HTMLTextAreaElement>(".yui-uc__dock textarea")!;
  field.value = "/status";
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await vi.waitFor(() =>
    expect(document.querySelector(".yui-uc__dock .yui-cmd-list:not([hidden])")).not.toBeNull(),
  );
  field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
  await vi.waitFor(() =>
    expect(controls).toHaveBeenCalledWith({
      preset: "natsume",
      op: { op: "command", name: "status", args: "" },
    }),
  );
  petBridge.emitSpeechStream({
    preset: "natsume",
    op: { op: "command-reply", reply: { kind: "settled", name: "status", text: "OK" } },
  });
  await vi.waitFor(() =>
    expect(document.querySelector(".yui-cmd-reply__head")?.textContent).toContain(
      "Natsume · /status",
    ),
  );
  document.querySelector<HTMLButtonElement>(".yui-cmd-reply__close")!.click();
  await vi.waitFor(() =>
    expect(controls).toHaveBeenLastCalledWith({
      preset: "natsume",
      op: { op: "command-reply-close" },
    }),
  );
});
