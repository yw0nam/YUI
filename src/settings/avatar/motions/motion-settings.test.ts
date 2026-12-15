import { describe, expect, it } from "vitest";
import {
  createMotionSettings,
  type MotionSettings,
  type MotionSettingsStorage,
  type MotionSettingsStore,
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

type SetterCase = [
  label: string,
  initial: MotionSettings,
  act: (store: MotionSettingsStore) => void,
  expected: MotionSettings,
];

const SETTERS: SetterCase[] = [
  [
    "sets a clip override",
    EMPTY,
    (s) => s.setOverride("happy", "cli1"),
    { ...EMPTY, clipOverrides: { happy: "cli1" } },
  ],
  [
    "clears a clip override",
    { ...EMPTY, clipOverrides: { happy: "cli1" } },
    (s) => s.setOverride("happy", null),
    EMPTY,
  ],
  [
    "adds a variant once without touching its switch-off",
    { ...EMPTY, disabledVariants: { dance: ["cli1"] } },
    (s) => {
      s.addVariant("dance", "cli2");
      s.addVariant("dance", "cli1");
      s.addVariant("dance", "cli1");
    },
    {
      ...EMPTY,
      addedVariants: { dance: ["cli2", "cli1"] },
      disabledVariants: { dance: ["cli1"] },
    },
  ],
  [
    "removes a variant and its switch-off, leaving the other members",
    {
      ...EMPTY,
      addedVariants: { dance: ["cli1", "cli2"] },
      disabledVariants: { dance: ["cli1"] },
    },
    (s) => s.removeVariant("dance", "cli1"),
    { ...EMPTY, addedVariants: { dance: ["cli2"] } },
  ],
  [
    "switches variant members off without duplicates",
    EMPTY,
    (s) => {
      s.setVariantOn("idle", "/motions/calm.vrma", false);
      s.setVariantOn("idle", "/motions/calm.vrma", false);
      s.setVariantOn("dance", "cli1", false);
    },
    { ...EMPTY, disabledVariants: { idle: ["/motions/calm.vrma"], dance: ["cli1"] } },
  ],
  [
    "switches variant members back on and drops empty keys",
    { ...EMPTY, disabledVariants: { idle: ["/motions/calm.vrma"], dance: ["cli1"] } },
    (s) => {
      s.setVariantOn("idle", "/motions/calm.vrma", true);
      s.setVariantOn("dance", "cli1", true);
    },
    EMPTY,
  ],
  [
    "switches an agent motion off without duplicates",
    EMPTY,
    (s) => {
      s.setAgentEnabled("happy", false);
      s.setAgentEnabled("happy", false);
    },
    { ...EMPTY, agentDisabled: ["happy"] },
  ],
  [
    "switches an agent motion back on",
    { ...EMPTY, agentDisabled: ["happy"] },
    (s) => s.setAgentEnabled("happy", true),
    EMPTY,
  ],
];

describe("createMotionSettings", () => {
  it.each(SETTERS)("%s", (_label, initial, act, expected) => {
    const storage = memoryStorage(initial);
    const store = createMotionSettings({ storage });

    act(store);
    expect(store.current()).toEqual(expected);
    expect(storage.load()).toEqual(expected);
  });
});
