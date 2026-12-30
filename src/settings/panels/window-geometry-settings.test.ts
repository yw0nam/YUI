// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  createWindowGeometrySettings,
  localStorageWindowGeometryStorage,
  type StoredWindowGeometry,
} from "./window-geometry-settings";

function memoryStorage() {
  let saved: StoredWindowGeometry | null = null;
  return {
    load: (): StoredWindowGeometry | null => saved,
    save: (s: StoredWindowGeometry): void => {
      saved = s;
    },
  };
}

describe("createWindowGeometrySettings", () => {
  it("setBounds then setPosition merge into one record", () => {
    const store = createWindowGeometrySettings({ storage: memoryStorage() });
    store.setBounds({ x: 0, y: 0, width: 400, height: 600 });
    store.setPosition({ x: 30, y: 50 });
    expect(store.get()).toEqual({ x: 30, y: 50, width: 400, height: 600 });
  });
});

describe("localStorageWindowGeometryStorage", () => {
  afterEach(() => localStorage.clear());

  it.each([
    ["full bounds", { x: 30, y: 50, width: 600, height: 600 }],
    ["position only", { x: 30, y: 50 }],
  ])("ignores a legacy yui.window.main record and restores a v2 %s record", (_name, record) => {
    localStorage.setItem(
      "yui.window.main",
      JSON.stringify({ x: 1, y: 2, width: 400, height: 600 }),
    );
    localStorage.setItem("yui.window.v2.main", JSON.stringify(record));
    const store = createWindowGeometrySettings({
      storage: localStorageWindowGeometryStorage("main"),
    });
    expect(store.get()).toEqual(record);
    store.dispose();
  });

  it("starts empty when only the legacy key exists and saves to the v2 key", () => {
    localStorage.setItem(
      "yui.window.main",
      JSON.stringify({ x: 1, y: 2, width: 400, height: 600 }),
    );
    const store = createWindowGeometrySettings({
      storage: localStorageWindowGeometryStorage("main"),
    });
    expect(store.get()).toEqual({});
    store.setPosition({ x: 30, y: 50 });
    expect(JSON.parse(localStorage.getItem("yui.window.v2.main")!)).toEqual({ x: 30, y: 50 });
    expect(JSON.parse(localStorage.getItem("yui.window.main")!)).toEqual({
      x: 1,
      y: 2,
      width: 400,
      height: 600,
    });
    store.dispose();
  });
});
