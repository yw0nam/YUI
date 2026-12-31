import { describe, expect, it, vi } from "vitest";
import type { BridgeTransport } from "../../../../io/bridge/core/bridge-core";
import { createArtifactBridge } from "./artifact-bridge";

function makeBus() {
  const listeners = new Map<string, Set<(raw: unknown) => void>>();
  const makeTransport = (): BridgeTransport => ({
    emit: vi.fn(),
    listen: vi.fn(() => () => {}),
    emitTo: vi.fn((_target, name, payload) => {
      for (const cb of [...(listeners.get(name) ?? [])]) cb(payload);
    }),
    listenOwn: vi.fn((name, cb) => {
      let set = listeners.get(name);
      if (!set) {
        set = new Set();
        listeners.set(name, set);
      }
      set.add(cb);
      return () => set!.delete(cb);
    }),
  });
  return { makeTransport };
}

describe("createArtifactBridge untrusted validation", () => {
  it("drops malformed ops and forwards only valid ones", () => {
    const bus = makeBus();
    const pet = createArtifactBridge(bus.makeTransport(), { windowKind: "pet" });
    const page = createArtifactBridge(bus.makeTransport(), {
      windowKind: "artifact",
      owner: "main",
    });
    const received: unknown[] = [];
    pet.onOp((op) => received.push(op));

    page.emitOp({ op: "close", generation: -1 });
    page.emitOp({ op: "presented", generation: 1.5, version: 1 });
    page.emitOp({ op: "open_link", generation: 1, version: 1, linkId: "" });
    page.emitOp({ op: "evil" } as never);
    page.emitOp({ op: "ready" });
    page.emitOp({ op: "close", generation: 2 });
    page.emitOp({ op: "presented", generation: 2, version: 3 });
    page.emitOp({ op: "open_link", generation: 2, version: 3, linkId: "l0" });

    expect(received).toEqual([
      { op: "ready" },
      { op: "close", generation: 2 },
      { op: "presented", generation: 2, version: 3 },
      { op: "open_link", generation: 2, version: 3, linkId: "l0" },
    ]);
    pet.dispose();
    page.dispose();
  });

  it("delivers an html payload", () => {
    const bus = makeBus();
    const pet = createArtifactBridge(bus.makeTransport(), { windowKind: "pet" });
    const page = createArtifactBridge(bus.makeTransport(), {
      windowKind: "artifact",
      owner: "main",
    });
    const shown: unknown[] = [];
    page.onShow((payload) => shown.push(payload));
    pet.emitShow("artifact", {
      id: "a1",
      title: "Report",
      kind: "html",
      content: "<p>x</p>",
      shownAt: 10,
      updated: false,
      version: 1,
      generation: 1,
      name: "Haneul",
      links: [],
    });
    expect(shown).toEqual([
      {
        id: "a1",
        title: "Report",
        kind: "html",
        content: "<p>x</p>",
        shownAt: 10,
        updated: false,
        version: 1,
        generation: 1,
        name: "Haneul",
        links: [],
      },
    ]);
    pet.dispose();
    page.dispose();
  });

  it("drops non-https links and malformed payloads on onShow", () => {
    const bus = makeBus();
    const pet = createArtifactBridge(bus.makeTransport(), { windowKind: "pet" });
    const page = createArtifactBridge(bus.makeTransport(), {
      windowKind: "artifact",
      owner: "main",
    });
    const shown: unknown[] = [];
    page.onShow((payload) => shown.push(payload));

    pet.emitShow("artifact", { id: "a", title: "Bad", kind: "html" } as never);
    pet.emitShow("artifact", {
      id: "a1",
      title: "Good",
      kind: "markdown",
      content: "hi",
      shownAt: 10,
      updated: false,
      version: 1,
      generation: 1,
      name: "Haneul",
      links: [
        { id: "l0", url: "https://example.com/ok" },
        { id: "l1", url: "http://example.com/no" },
        { id: "l2", url: "javascript:alert(1)" },
        { id: "", url: "https://example.com/empty" },
      ],
    });

    expect(shown).toHaveLength(1);
    expect((shown[0] as { links: unknown[] }).links).toEqual([
      { id: "l0", url: "https://example.com/ok" },
    ]);
    pet.dispose();
    page.dispose();
  });
});
