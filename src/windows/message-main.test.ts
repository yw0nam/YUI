// @vitest-environment jsdom
/**
 * message-main.test.ts — the popped-out window carries the delegation chip and the reasoning.
 *
 * The socket lives in the pet window, so this window mirrors its state, its delegations list and
 * its reasoning over the cross-window bridge. The chip sits beside the name plate and the reasoning
 * opens at the top of the bubble. Both draw whatever state arrives; disconnected — no transport in
 * use — draws no chip.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../styles.css", () => ({}));
vi.mock("../ui/message/message-window.css", () => ({}));
vi.mock("../ui/surfaces/surfaces.css", () => ({}));
vi.mock("../ui/tokens.css", () => ({}));
vi.mock("../ui/chips/delegation-chip.css", () => ({}));
vi.mock("../ui/chips/delegation-rows.css", () => ({}));
// The real switch with its reload observed: jsdom cannot navigate.
const { reload } = vi.hoisted(() => ({ reload: vi.fn() }));
vi.mock("../app/settings/wire-preset", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../app/settings/wire-preset")>();
  return {
    wirePresetSwitch: vi.fn<typeof actual.wirePresetSwitch>((deps) =>
      actual.wirePresetSwitch({ ...deps, reload }),
    ),
  };
});

import { createMessageBridge, type MessageControlOp } from "../io/bridge/message/message-bridge";
import type { ReasoningState } from "../io/bridge/reasoning/reasoning-store";
import { createSettingsBridge, type SettingsBridge } from "../io/bridge/settings-bridge";
import type { DelegationItem } from "../io/chat/push/push-frames";
import type { PushSocketState } from "../io/chat/push/push-socket";
import { setLocale, t } from "../ui/i18n";

const NOW = 1_789_365_900_000;

function running(id: string): DelegationItem {
  return { id, title: `work ${id}`, started_at: NOW - 60_000, state: "running" };
}

let petBridge: SettingsBridge;

/** Boots the window and waits for the chip the bootstrap mounts. */
async function boot(): Promise<void> {
  document.body.innerHTML = '<div id="app"></div>';
  await import("./message-main");
  await vi.waitFor(() => expect(document.querySelector(".yui-deleg")).not.toBeNull());
}

function chipEl(): HTMLElement {
  return document.querySelector<HTMLElement>(".yui-deleg")!;
}

function label(): string {
  return document.querySelector<HTMLElement>(".yui-deleg__label")!.textContent ?? "";
}

function thinkEl(): HTMLDetailsElement {
  return document.querySelector<HTMLDetailsElement>(".yui-bubble__think")!;
}

function bubbleEl(): HTMLElement {
  return document.querySelector<HTMLElement>(".yui-bubble")!;
}

/** The pet window answers the ask every mirror sends on creation, then pushes its own updates. */
function answer(state: PushSocketState, items: DelegationItem[] = []): void {
  petBridge.onPushStateAsk(() => petBridge.emitPushState(state));
  petBridge.onDelegationsAsk(() => petBridge.emitDelegations(items));
  petBridge.emitPushState(state);
  petBridge.emitDelegations(items);
}

/** The pet window answers the reasoning ask the mirror sends on creation, then pushes its own state. */
function answerReasoning(state: ReasoningState): void {
  petBridge.onReasoningAsk(() => petBridge.emitReasoning(state));
  petBridge.emitReasoning(state);
}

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
  petBridge = createSettingsBridge(undefined, { windowKind: "pet" });
});

afterEach(() => {
  petBridge.dispose();
  window.dispatchEvent(new Event("beforeunload"));
  document.body.innerHTML = "";
  localStorage.clear();
  vi.restoreAllMocks();
  setLocale("en");
});

it("names the plate with the character's name the pet window sends", async () => {
  const pet = createMessageBridge(undefined, { windowKind: "pet" });
  await boot();

  pet.emitSurface({ op: "name", name: "Yui" });

  await vi.waitFor(() =>
    expect(document.querySelector(".yui-plate-row .yui-plate__name")?.textContent).toBe("Yui"),
  );
  pet.dispose();
});

it("mounts the plate and the delegation chip in the plate's row", async () => {
  await boot();

  const row = document.querySelector<HTMLElement>(".yui-plate-row")!;
  const children = [...row.children];
  expect(children.map((el) => el.className.split(" ")[0])).toEqual(["yui-plate", "yui-deleg"]);
}, 15_000);

it("draws the lost pill while the mirrored socket is not ready", async () => {
  await boot();

  answer({ kind: "reconnecting", delay_ms: 4_000 });

  await vi.waitFor(() => expect(label()).toBe("Reconnecting"));
  expect(chipEl().classList.contains("is-lost")).toBe(true);
  expect(chipEl().hidden).toBe(false);
});

it("draws the running count once the mirrored socket is ready", async () => {
  await boot();

  answer({ kind: "ready", chat_id: "yui-3f9a2c1d", base_url: "http://127.0.0.1:8646" }, [
    running("d-1"),
    running("d-2"),
  ]);

  await vi.waitFor(() => expect(label()).toBe(t("deleg.chip_running", { n: 2 })));
  expect(chipEl().hidden).toBe(false);
});

it("stays hidden while the socket is ready with nothing running", async () => {
  await boot();

  answer({ kind: "ready", chat_id: "yui-3f9a2c1d", base_url: "http://127.0.0.1:8646" });

  await vi.waitFor(() => expect(chipEl().classList.contains("is-lost")).toBe(false));
  expect(chipEl().hidden).toBe(true);
});

it("stays bare until the pet window answers where the socket stands", async () => {
  await boot();

  expect(chipEl().hidden).toBe(true);
});

// The window reads the pet window's states, not the chat protocol in storage.
it("shows the lost pill even where storage names a non-push protocol", async () => {
  localStorage.setItem("yui.endpoints", JSON.stringify({ chat_api: "responses" }));
  await boot();

  answer({ kind: "reconnecting", delay_ms: 4_000 });

  await vi.waitFor(() => expect(label()).toBe("Reconnecting"));
  expect(chipEl().hidden).toBe(false);
});

it("asks the character window for the settings surface when the lost chip is tapped", async () => {
  const petMessageBridge = createMessageBridge(undefined, { windowKind: "pet" });
  const seen: MessageControlOp[] = [];
  petMessageBridge.onControl((op) => seen.push(op));
  await boot();
  answer({ kind: "reconnecting", delay_ms: 4_000 });
  await vi.waitFor(() => expect(chipEl().hidden).toBe(false));

  document.querySelector<HTMLButtonElement>(".yui-deleg__chip")!.click();

  await vi.waitFor(() => expect(seen.map((op) => op.op)).toContain("open-settings"));
  petMessageBridge.dispose();
});

// The reasoning opens at the top of the bubble; it draws the mirror's text whatever the socket does.
it("shows the mirrored reasoning, closed, at the top of the bubble", async () => {
  await boot();
  answer({ kind: "ready", chat_id: "yui-3f9a2c1d", base_url: "http://127.0.0.1:8646" });
  answerReasoning({ text: "checking the logs", live: true });

  await vi.waitFor(() => expect(thinkEl().hidden).toBe(false));
  expect(thinkEl().open).toBe(false);
  expect(document.querySelector<HTMLElement>(".yui-bubble__think-text")!.textContent).toBe(
    "checking the logs",
  );
});

it("shows the bubble for reasoning before any push state arrives, while the delegation chip still waits", async () => {
  await boot();

  answerReasoning({ text: "too early", live: true });

  await vi.waitFor(() => expect(thinkEl().hidden).toBe(false));
  expect(bubbleEl().hidden).toBe(false);
  expect(chipEl().hidden).toBe(true);
});

it("keeps the reasoning when the transport disconnects, and hides the delegation chip", async () => {
  await boot();
  answer({ kind: "reconnecting", delay_ms: 4_000 });
  answerReasoning({ text: "hmm", live: true });
  await vi.waitFor(() => expect(chipEl().hidden).toBe(false));
  await vi.waitFor(() => expect(thinkEl().hidden).toBe(false));

  petBridge.emitPushState({ kind: "disconnected" });
  await vi.waitFor(() => expect(chipEl().hidden).toBe(true));
  expect(chipEl().classList.contains("is-lost")).toBe(false);

  expect(thinkEl().hidden).toBe(false);
});

it("draws the quote op and restores a sent message into the summoned input", async () => {
  const petMessageBridge = createMessageBridge(undefined, { windowKind: "pet" });
  await boot();

  petMessageBridge.emitSurface({ op: "quote", quote: { text: "hi", via: "text", images: 0 } });
  await vi.waitFor(() =>
    expect(document.querySelector(".yui-bubble__quote-text")!.textContent).toBe("hi"),
  );
  expect(bubbleEl().classList.contains("is-visible")).toBe(true);

  petMessageBridge.emitSurface({ op: "summon-input" });
  const form = document.querySelector<HTMLFormElement>(".yui-input")!;
  await vi.waitFor(() => expect(form.classList.contains("is-open")).toBe(true));
  petMessageBridge.emitSurface({ op: "restore-input", text: "hi", images: [] });

  await vi.waitFor(() =>
    expect(document.querySelector<HTMLTextAreaElement>(".yui-input__field")!.value).toBe("hi"),
  );
  petMessageBridge.dispose();
});

it("reloads when the pet window's preset switch arrives over the settings bridge", async () => {
  const list = [
    { id: "default", name: "default" },
    { id: "aaaa0001", name: "natsume" },
  ];
  localStorage.setItem("yui.presets", JSON.stringify({ active: "default", list }));
  await boot();

  localStorage.setItem("yui.presets", JSON.stringify({ active: "aaaa0001", list }));
  await petBridge.emitPresetChanged({ active: "aaaa0001" });

  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
});

it("keeps a bound message window on its preset after a foreign activation", async () => {
  history.replaceState(null, "", "/?preset=a");
  const list = [
    { id: "default", name: "Default" },
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ];
  localStorage.setItem("yui.presets", JSON.stringify({ active: "default", list }));
  try {
    await boot();
    const { wirePresetSwitch } = await import("../app/settings/wire-preset");
    expect(wirePresetSwitch).toHaveBeenCalledWith(expect.objectContaining({ boundId: "a" }));
    localStorage.setItem("yui.presets", JSON.stringify({ active: "b", list }));
    await petBridge.emitPresetChanged({ active: "b" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reload).not.toHaveBeenCalled();
  } finally {
    window.dispatchEvent(new Event("beforeunload"));
    history.replaceState(null, "", "/");
  }
});
