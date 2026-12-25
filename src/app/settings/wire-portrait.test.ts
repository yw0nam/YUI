import { describe, expect, it, vi } from "vitest";
import type { storePortrait } from "../../io/assets/card/card-portrait";
import type { VrmLoadResult } from "../../renderer";
import type { PresetRegistry } from "../../settings/preset/preset-registry";
import { wantsPortrait, wirePortrait } from "./wire-portrait";

const PRESET = "abcd1234";
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup(storeImpl?: (presetId: string, dataUrl: string) => Promise<string>) {
  let listener: ((result: VrmLoadResult) => void) | undefined;
  const store = vi.fn(
    storeImpl ?? (async (_presetId: string, _dataUrl: string) => "asset://head.png?v=00000001"),
  );
  const setPortrait = vi.fn(() => true);
  const registry = {
    get: () => ({ active: PRESET, list: [{ id: PRESET, name: "Mio" }] }),
    setPortrait,
  } as unknown as Pick<PresetRegistry, "get" | "setPortrait">;
  const warn = vi.fn();
  const dispose = wirePortrait({
    presetId: PRESET,
    registry,
    onVrmLoaded: (cb) => {
      listener = cb;
      return () => {
        listener = undefined;
      };
    },
    store: store as unknown as typeof storePortrait,
    log: { warn },
  });
  return {
    deliver: (result: VrmLoadResult) => listener?.(result),
    store,
    setPortrait,
    warn,
    dispose,
  };
}

describe("wantsPortrait", () => {
  it.each([
    ["no photo", { id: PRESET, name: "Mio" }, true],
    ["a portrait of an earlier model", { id: PRESET, name: "Mio", portrait: "asset://p" }, true],
    ["a photo", { id: PRESET, name: "Mio", thumbnail: "asset://t" }, false],
  ])("a preset with %s", (_case, entry, wanted) => {
    const registry = { get: () => ({ active: "default", list: [entry] }) };
    expect(wantsPortrait(registry, PRESET)).toBe(wanted);
  });
});

describe("wirePortrait", () => {
  it("skips a load that did not ask for a portrait", async () => {
    const { deliver, store, setPortrait, warn } = setup();

    deliver({ metaName: "Mio" });
    await flush();

    expect(store).not.toHaveBeenCalled();
    expect(setPortrait).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("clears the stored portrait when the render failed", async () => {
    const { deliver, store, setPortrait, warn } = setup();

    deliver({ metaName: "Mio", portrait: null });
    await flush();

    expect(store).not.toHaveBeenCalled();
    expect(setPortrait.mock.calls).toEqual([[PRESET, null]]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("stores the picture through the native command and puts its URL on the preset", async () => {
    const { deliver, store, setPortrait } = setup();

    deliver({ metaName: "Mio", portrait: "data:image/png;base64,AAAA" });
    await flush();

    expect(store.mock.calls).toEqual([[PRESET, "data:image/png;base64,AAAA"]]);
    expect(setPortrait.mock.calls).toEqual([[PRESET, "asset://head.png?v=00000001"]]);
  });

  it("runs stores one after another so the newest picture lands last", async () => {
    let finishFirst: (url: string) => void = () => {};
    const first = new Promise<string>((resolve) => {
      finishFirst = resolve;
    });
    const secondUrl = "asset://head.png?v=00000002";
    const { deliver, store, setPortrait } = setup((_, dataUrl) =>
      dataUrl.endsWith("1") ? first : Promise.resolve(secondUrl),
    );

    deliver({ metaName: "Mio", portrait: "data:image/png;base64,1" });
    deliver({ metaName: "Mio", portrait: "data:image/png;base64,2" });
    await flush();

    expect(store.mock.calls).toEqual([[PRESET, "data:image/png;base64,1"]]);
    expect(setPortrait).not.toHaveBeenCalled();

    finishFirst("asset://head.png?v=00000001");
    await vi.waitFor(() => expect(setPortrait.mock.calls).toHaveLength(2));

    expect(store.mock.calls).toEqual([
      [PRESET, "data:image/png;base64,1"],
      [PRESET, "data:image/png;base64,2"],
    ]);
    expect(setPortrait.mock.calls).toEqual([
      [PRESET, "asset://head.png?v=00000001"],
      [PRESET, secondUrl],
    ]);
  });

  it("clears the stored portrait and logs portrait_store_failed when the store rejects", async () => {
    const { deliver, store, setPortrait, warn } = setup(async () => {
      throw new Error("disk full");
    });

    deliver({ metaName: "Mio", portrait: "data:image/png;base64,AAAA" });
    await vi.waitFor(() => expect(setPortrait).toHaveBeenCalled());

    expect(store).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toBe("portrait_store_failed");
    expect(setPortrait.mock.calls).toEqual([[PRESET, null]]);
  });
});
