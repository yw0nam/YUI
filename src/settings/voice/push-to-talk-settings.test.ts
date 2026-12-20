import { describe, expect, it } from "vitest";
import { createPushToTalkSettings, mergePushToTalk } from "./push-to-talk-settings";

function memoryStorage(initial: { accelerator: string | null } | null) {
  let saved = initial;
  return {
    load: () => saved,
    save: (value: { accelerator: string | null }) => {
      saved = value;
    },
  };
}

describe("createPushToTalkSettings", () => {
  it("reads null when nothing is stored", () => {
    expect(createPushToTalkSettings({ storage: memoryStorage(null) }).get()).toBeNull();
  });

  it.each(["", "Ctrl+Shift+K"])("keeps %j across a reload", (accelerator) => {
    const storage = memoryStorage(null);
    createPushToTalkSettings({ storage }).set(accelerator);

    expect(createPushToTalkSettings({ storage }).get()).toBe(accelerator);
  });

  it.each([
    ["Ctrl+Shift+K"],
    [{ accelerator: 42 }],
    [{ accelerator: false }],
    [{}],
    [[]],
  ])("falls back to null for a bad stored value %j", (bad) => {
    const storage = memoryStorage(bad as never);

    expect(createPushToTalkSettings({ storage }).get()).toBeNull();
  });
});

describe("mergePushToTalk", () => {
  it.each([
    ["Ctrl+Shift+K", null, "Ctrl+Shift+K"],
    ["Ctrl+Shift+K", "", ""],
    ["Ctrl+Shift+K", "Alt+Space", "Alt+Space"],
  ])("bundled %j with stored %j merges to %j", (bundled, stored, expected) => {
    expect(mergePushToTalk(bundled, stored)).toBe(expected);
  });
});
