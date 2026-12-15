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
import { createMessageBridge, type MessageControlOp } from "../io/bridge/message/message-bridge";
import type { ReasoningState } from "../io/bridge/reasoning/reasoning-store";
import { createSettingsBridge, type SettingsBridge } from "../io/bridge/settings-bridge";
import type { WebSocketClientState } from "../io/chat/websocket/websocket-client";
import type { DelegationItem } from "../io/chat/websocket/websocket-frames";
import { setLocale } from "../ui/i18n";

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
function answer(state: WebSocketClientState, items: DelegationItem[] = []): void {
  petBridge.onWebSocketStateAsk(() => petBridge.emitWebSocketState(state));
  petBridge.onDelegationsAsk(() => petBridge.emitDelegations(items));
  petBridge.emitWebSocketState(state);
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
  vi.unstubAllGlobals();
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

const READY: WebSocketClientState = {
  kind: "ready",
  chat_id: "yui-3f9a2c1d",
  base_url: "http://127.0.0.1:8646",
};
const isLost = () => chipEl().classList.contains("is-lost");

it.each<[string, () => Promise<void>, { label: string; lost: boolean; hidden: boolean }]>([
  [
    "draws the lost pill while the mirrored socket is not ready",
    async () => {
      await boot();
      answer({ kind: "reconnecting", delay_ms: 4_000 });
    },
    { label: "Reconnecting", lost: true, hidden: false },
  ],
  [
    "draws the running count once the mirrored socket is ready",
    async () => {
      await boot();
      answer(READY, [running("d-1"), running("d-2")]);
    },
    { label: "2 tasks in progress", lost: false, hidden: false },
  ],
  [
    "stays hidden while the socket is ready with nothing running",
    async () => {
      await boot();
      answer({ kind: "reconnecting", delay_ms: 4_000 });
      await vi.waitFor(() => expect(isLost()).toBe(true));
      petBridge.emitWebSocketState(READY);
      petBridge.emitDelegations([]);
      await vi.waitFor(() => expect(isLost()).toBe(false));
    },
    // The label fades out with the chip; only the hiding counts.
    { label: expect.any(String), lost: false, hidden: true },
  ],
  [
    "stays bare until the pet window answers where the socket stands",
    async () => {
      let asked = false;
      petBridge.onWebSocketStateAsk(() => {
        asked = true;
      });
      await boot();
      await vi.waitFor(() => expect(asked).toBe(true));
    },
    { label: "", lost: false, hidden: true },
  ],
])("%s", async (_, run, expected) => {
  await run();

  await vi.waitFor(() =>
    expect({ label: label(), lost: isLost(), hidden: chipEl().hidden }).toEqual(expected),
  );
});

// The window reads the pet window's states, not the chat protocol in storage.
it("shows the lost pill even where storage names a non-WebSocket protocol", async () => {
  localStorage.setItem("yui.endpoints", JSON.stringify({ chat_api: "chat_completions" }));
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

it("shows the bubble for reasoning before any WebSocket state arrives, while the delegation chip still waits", async () => {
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

  petBridge.emitWebSocketState({ kind: "disconnected" });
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
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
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

it("keeps a bound message window on its preset's face, without a reload, after a foreign activation", async () => {
  history.replaceState(null, "", "/?preset=a");
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const list = [
    { id: "default", name: "Default" },
    { id: "a", name: "A", thumbnail: "/thumbs/a.png" },
    { id: "b", name: "B", thumbnail: "/thumbs/b.png" },
  ];
  localStorage.setItem("yui.presets", JSON.stringify({ active: "default", list }));
  try {
    await boot();
    localStorage.setItem("yui.presets", JSON.stringify({ active: "b", list }));
    await petBridge.emitPresetChanged({ active: "b" });
    // The channel delivers in order: once the window applies a later theme, it has read the switch.
    localStorage.setItem("yui.theme", JSON.stringify({ theme: "hearth" }));
    await petBridge.emitSettingsChanged();
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe("hearth"));

    expect(document.querySelector<HTMLImageElement>(".yui-plate__face img")?.src).toBe(
      `${location.origin}/thumbs/a.png`,
    );
    expect(reload).not.toHaveBeenCalled();
  } finally {
    window.dispatchEvent(new Event("beforeunload"));
    history.replaceState(null, "", "/");
  }
});
