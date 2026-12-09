// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  createClickThroughSettings,
  localStorageClickThroughStorage,
} from "./click-through-settings";

afterEach(() => {
  localStorage.clear();
});

describe("createClickThroughSettings", () => {
  it("defaults to false and keeps true for its window label only", () => {
    const main = createClickThroughSettings({
      storage: localStorageClickThroughStorage("main"),
    });
    const bound = createClickThroughSettings({
      storage: localStorageClickThroughStorage("pet-a"),
    });
    expect(main.get().enabled).toBe(false);
    expect(bound.get().enabled).toBe(false);

    main.setEnabled(true);

    expect(main.get().enabled).toBe(true);
    expect(localStorage.getItem("yui.click-through.main")).toBe(JSON.stringify({ enabled: true }));
    expect(localStorage.getItem("yui.click-through.pet-a")).toBeNull();

    const mainReloaded = createClickThroughSettings({
      storage: localStorageClickThroughStorage("main"),
    });
    const boundReloaded = createClickThroughSettings({
      storage: localStorageClickThroughStorage("pet-a"),
    });
    expect(mainReloaded.get().enabled).toBe(true);
    expect(boundReloaded.get().enabled).toBe(false);

    main.dispose();
    bound.dispose();
    mainReloaded.dispose();
    boundReloaded.dispose();
  });
});
