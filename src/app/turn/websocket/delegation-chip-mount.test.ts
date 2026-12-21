// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDelegationsStore } from "../../../io/bridge/delegations/delegations-store";
import type { WebSocketClientState } from "../../../io/chat/websocket/websocket-client";
import { createDelegationChipSettings } from "../../../settings/panels/delegation-chip-settings";
import {
  createMessageWindowSettings,
  type MessageWindowMode,
} from "../../../settings/panels/message-window-settings";
import type { WebSocketStatePort } from "../../../ui/chips/delegation-chip";
import { setLocale } from "../../../ui/i18n";
import { createDelegationChipMount, messageWindowSuppression } from "./delegation-chip-mount";

const READY: WebSocketClientState = {
  kind: "ready",
  chat_id: "yui-3f9a2c1d",
  base_url: "http://127.0.0.1:8646",
};
const RUNNING = {
  id: "d-1",
  title: "work",
  started_at: 1_789_365_900_000,
  state: "running" as const,
};

const active: Array<{ dispose(): void }> = [];

function fakeWebSocketState(): WebSocketStatePort {
  return { getState: () => READY, onState: () => () => {} };
}

function endFadeOut(el: HTMLElement): void {
  const event = new Event("transitionend") as TransitionEvent & { propertyName: string };
  Object.defineProperty(event, "propertyName", { value: "opacity", configurable: true });
  el.dispatchEvent(event);
}

describe("createDelegationChipMount", () => {
  beforeEach(() => {
    setLocale("en");
    localStorage.clear();
  });

  afterEach(() => {
    for (const mount of active.splice(0)) mount.dispose();
    localStorage.clear();
    document.body.innerHTML = "";
    setLocale("en");
  });

  function setup(suppressed: boolean | undefined) {
    let hidden = suppressed;
    const subs = new Set<() => void>();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const delegations = createDelegationsStore();
    delegations.replace([RUNNING]);
    const mount = createDelegationChipMount({
      mount: host,
      store: delegations,
      webSocketState: fakeWebSocketState(),
      onOpenSettings: () => {},
      ...(suppressed === undefined
        ? {}
        : {
            suppression: {
              get: () => hidden!,
              subscribe: (cb: () => void) => {
                subs.add(cb);
                return () => {
                  subs.delete(cb);
                };
              },
            },
          }),
    });
    active.push(mount);
    return {
      host,
      mount,
      delegations,
      subs,
      setSuppressed(next: boolean) {
        hidden = next;
        for (const cb of subs) cb();
      },
    };
  }

  const chipEl = (host: HTMLElement): HTMLElement | null =>
    host.querySelector<HTMLElement>(".yui-deleg");

  it("begins suppressed while the port reads hidden", () => {
    const { host, mount } = setup(true);

    mount.create();

    expect(chipEl(host)?.hidden).toBe(true);
  });

  it("follows the suppression port once created", () => {
    const { host, mount, setSuppressed } = setup(false);
    mount.create();
    const el = chipEl(host)!;
    expect(el.hidden).toBe(false);

    setSuppressed(true);
    endFadeOut(el);
    expect(el.hidden).toBe(true);

    setSuppressed(false);
    expect(el.hidden).toBe(false);
  });

  it("never suppresses when the host passes no port", () => {
    const { host, mount } = setup(undefined);
    mount.create();

    expect(chipEl(host)?.hidden).toBe(false);
  });

  it("removes the suppression subscription and the resources on dispose, idempotently", () => {
    const { host, mount, subs, setSuppressed } = setup(false);
    mount.create();
    expect(chipEl(host)).not.toBeNull();

    mount.dispose();
    expect(chipEl(host)).toBeNull();
    expect(subs.size).toBe(0);

    setSuppressed(true);
    expect(subs.size).toBe(0);

    expect(() => mount.dispose()).not.toThrow();
  });

  it("an injected fold store survives the mount's dispose and feeds the next chip", () => {
    const { mount: first } = setup(undefined);
    const shared = createDelegationChipSettings();
    const seen = vi.fn();
    shared.subscribe(seen);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const withStore = createDelegationChipMount({
      mount: host,
      store: createDelegationsStore(),
      webSocketState: fakeWebSocketState(),
      onOpenSettings: () => {},
      collapsed: shared,
    });
    active.push(withStore);

    withStore.create();
    withStore.dispose();
    withStore.create();
    shared.setCollapsed(true);

    expect(chipEl(host)?.classList.contains("is-mini")).toBe(true);
    expect(seen).toHaveBeenCalledOnce();
    first.dispose();
  });

  it("builds the pet's suppression port from the pet's own mode reader", () => {
    const store = createMessageWindowSettings();
    // The pet's reader carries the isTauri guard — outside Tauri it answers docked.
    let readerMode: MessageWindowMode = "docked";
    const subs = new Set<() => void>();
    const port = messageWindowSuppression({
      getMode: () => readerMode,
      subscribe: (cb: () => void) => {
        subs.add(cb);
        return () => {
          subs.delete(cb);
        };
      },
    });

    store.setMode("popped");
    expect(port.get()).toBe(false);

    readerMode = "popped";
    expect(port.get()).toBe(true);

    let notified = 0;
    port.subscribe(() => notified++);
    for (const cb of [...subs]) cb();
    expect(notified).toBe(1);
  });
});
