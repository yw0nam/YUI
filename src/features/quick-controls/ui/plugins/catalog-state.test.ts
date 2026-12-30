/** catalog-state.test.ts — the catalog state's timers across dispose. */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogEntry } from "../../../../io/mcp-host/mcp-host";
import { createCatalogState } from "./catalog-state";

afterEach(() => {
  vi.useRealTimers();
});

/** Lets every microtask of the load's promise chain run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe("createCatalogState", () => {
  it("leaves no timer when a check's load resolves after dispose", async () => {
    vi.useFakeTimers();
    let load: (entries: CatalogEntry[]) => void = () => {};
    const catalog = vi.fn(
      () =>
        new Promise<CatalogEntry[]>((resolve) => {
          load = resolve;
        }),
    );
    const state = createCatalogState({ manage: { catalog }, plugins: () => [], notify: () => {} });

    state.check();
    state.dispose();
    load([]);
    await settle();

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    [
      { code: "network_error", message: "plugin catalog unavailable: error sending request" },
      "network_error",
    ],
    ["plugin catalog unavailable: error sending request", undefined],
  ] as const)("keeps the code only when a rejected load carries one: %j", async (rejection, code) => {
    const catalog = vi.fn(async (): Promise<CatalogEntry[]> => {
      throw rejection;
    });
    const state = createCatalogState({ manage: { catalog }, plugins: () => [], notify: () => {} });

    await state.load();

    expect(state.list(new Set())).toStrictEqual({
      state: "error",
      entries: [],
      error: "plugin catalog unavailable: error sending request",
      loading: false,
      ...(code ? { code } : {}),
    });
  });

  it("shows loading while a shown list reloads", async () => {
    const loads: ((entries: CatalogEntry[]) => void)[] = [];
    const catalog = vi.fn(
      () =>
        new Promise<CatalogEntry[]>((resolve) => {
          loads.push(resolve);
        }),
    );
    const state = createCatalogState({ manage: { catalog }, plugins: () => [], notify: () => {} });
    const entry: CatalogEntry = {
      id: "github-prs",
      source: "community",
      version: "1.0.0",
      summary: null,
      error: null,
    };

    const first = state.load();
    expect(state.list(new Set()).loading).toBe(true);
    loads[0]([entry]);
    await first;
    expect(state.list(new Set())).toMatchObject({ state: "ok", entries: [entry], loading: false });

    const second = state.load();
    expect(state.list(new Set())).toMatchObject({ state: "ok", entries: [entry], loading: true });
    loads[1]([]);
    await second;
    expect(state.list(new Set())).toMatchObject({ state: "ok", entries: [], loading: false });
  });
});
