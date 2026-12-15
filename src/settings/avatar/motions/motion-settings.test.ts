import { describe, expect, it, vi } from "vitest";
import {
  createMotionSettings,
  type MotionSettings,
  type MotionSettingsStorage,
} from "./motion-settings";

const EMPTY: MotionSettings = {
  clipOverrides: {},
  addedVariants: {},
  disabledVariants: {},
  agentDisabled: [],
};

function memoryStorage(initial?: MotionSettings): MotionSettingsStorage & {
  load(): MotionSettings | null;
} {
  let raw: string | null = initial ? JSON.stringify(initial) : null;
  return {
    load: () => (raw === null ? null : JSON.parse(raw)),
    save: (s) => {
      raw = JSON.stringify(s);
    },
  };
}

describe("createMotionSettings", () => {
  it("starts from the persisted settings, or empty settings when storage is empty or malformed", () => {
    const stored: MotionSettings = {
      clipOverrides: { happy: "cli1" },
      addedVariants: { dance: ["cli1"] },
      disabledVariants: { idle: ["/motions/calm.vrma"] },
      agentDisabled: ["calm"],
    };

    expect(createMotionSettings().current()).toEqual(EMPTY);
    expect(createMotionSettings({ storage: memoryStorage(stored) }).current()).toEqual(stored);
    expect(
      createMotionSettings({
        storage: {
          load: () => ({ ...EMPTY, agentDisabled: "no" }) as never,
          save: () => {},
        },
      }).current(),
    ).toEqual(EMPTY);
  });

  it("sets and clears a clip override", () => {
    const storage = memoryStorage();
    const store = createMotionSettings({ storage });

    store.setOverride("happy", "cli1");
    expect(store.current()).toEqual({ ...EMPTY, clipOverrides: { happy: "cli1" } });
    expect(storage.load()).toEqual({ ...EMPTY, clipOverrides: { happy: "cli1" } });

    store.setOverride("happy", null);
    expect(store.current()).toEqual(EMPTY);
  });

  it("adds a variant without duplicates and clears its switch-off", () => {
    const store = createMotionSettings({
      storage: memoryStorage({ ...EMPTY, disabledVariants: { dance: ["cli1"] } }),
    });

    store.addVariant("dance", "cli1");
    expect(store.current()).toEqual({ ...EMPTY, addedVariants: { dance: ["cli1"] } });

    store.addVariant("dance", "cli1");
    store.addVariant("dance", "cli2");
    expect(store.current()).toEqual({
      ...EMPTY,
      addedVariants: { dance: ["cli1", "cli2"] },
    });
  });

  it("removes a variant and its switch-off, leaving the other members", () => {
    const store = createMotionSettings({
      storage: memoryStorage({
        ...EMPTY,
        addedVariants: { dance: ["cli1", "cli2"] },
        disabledVariants: { dance: ["cli1"] },
      }),
    });

    store.removeVariant("dance", "cli1");
    expect(store.current()).toEqual({ ...EMPTY, addedVariants: { dance: ["cli2"] } });
  });

  it("switches a variant member off and back on without duplicates", () => {
    const store = createMotionSettings();

    store.setVariantOn("idle", "/motions/calm.vrma", false);
    store.setVariantOn("idle", "/motions/calm.vrma", false);
    store.setVariantOn("dance", "cli1", false);
    expect(store.current()).toEqual({
      ...EMPTY,
      disabledVariants: { idle: ["/motions/calm.vrma"], dance: ["cli1"] },
    });

    store.setVariantOn("idle", "/motions/calm.vrma", true);
    store.setVariantOn("dance", "cli1", true);
    expect(store.current()).toEqual(EMPTY);
  });

  it("switches an agent motion off and back on", () => {
    const store = createMotionSettings();

    store.setAgentEnabled("happy", false);
    store.setAgentEnabled("happy", false);
    expect(store.current()).toEqual({ ...EMPTY, agentDisabled: ["happy"] });

    store.setAgentEnabled("happy", true);
    expect(store.current()).toEqual(EMPTY);
  });

  it("notifies subscribers once per change and stays silent on a no-op", () => {
    const store = createMotionSettings();
    const seen = vi.fn();
    store.subscribe(seen);

    store.setAgentEnabled("happy", false);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenLastCalledWith({ ...EMPTY, agentDisabled: ["happy"] });

    store.setAgentEnabled("happy", false);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("adopts another window's write on reload and keeps both windows' changes", () => {
    const storage = memoryStorage();
    const windowA = createMotionSettings({ storage });
    const windowB = createMotionSettings({ storage });

    windowA.setOverride("happy", "cli1");
    windowB.setAgentEnabled("calm", false);
    expect(storage.load()).toEqual({
      ...EMPTY,
      clipOverrides: { happy: "cli1" },
      agentDisabled: ["calm"],
    });

    windowA.reloadFromStorage();
    expect(windowA.current()).toEqual({
      ...EMPTY,
      clipOverrides: { happy: "cli1" },
      agentDisabled: ["calm"],
    });
  });
});
