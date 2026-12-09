import { describe, expect, it, vi } from "vitest";
import { createFlagSettings } from "../../../settings/persisted-store";
import { wireClickThrough } from "./wire-click-through";

describe("wireClickThrough", () => {
  it("applies and reports a stored true at creation, takes tray clicks, and reports false when turned off", () => {
    const store = createFlagSettings(true);
    const hitTest = { setPassthrough: vi.fn() };
    let trayClick: ((on: boolean) => void) | null = null;
    const unlistenTray = vi.fn();
    const tray = {
      report: vi.fn(async () => {}),
      onTrayClick: vi.fn((cb: (on: boolean) => void) => {
        trayClick = cb;
        return unlistenTray;
      }),
    };

    const dispose = wireClickThrough({ store, hitTest, tray });

    expect(hitTest.setPassthrough.mock.calls).toEqual([[true]]);
    expect(tray.report.mock.calls).toEqual([[true]]);

    trayClick?.(false);
    expect(store.get().enabled).toBe(false);
    expect(hitTest.setPassthrough.mock.calls).toEqual([[true], [false]]);
    expect(tray.report.mock.calls).toEqual([[true], [false]]);

    trayClick?.(true);
    expect(store.get().enabled).toBe(true);
    expect(hitTest.setPassthrough.mock.calls).toEqual([[true], [false], [true]]);
    expect(tray.report.mock.calls).toEqual([[true], [false], [true]]);

    store.setEnabled(false);
    expect(tray.report.mock.calls).toEqual([[true], [false], [true], [false]]);

    dispose();
    expect(unlistenTray).toHaveBeenCalledOnce();
    store.dispose();
  });
});
