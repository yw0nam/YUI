// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type { PersistedStorage } from "../persisted-store";
import {
  type ContextWordingKey,
  type ContextWordingOverrides,
  createContextWordingSettings,
  localStorageContextWordingStorage,
} from "./context-wording-settings";

function memoryStorage(initial: unknown = null): PersistedStorage<ContextWordingOverrides> {
  let stored: unknown = initial;
  return {
    load: () => stored as ContextWordingOverrides | null,
    save: (next) => {
      stored = next;
    },
  };
}

const DND_FOCUS_DEFAULT = "the character is in a focus session the user started{{age}}{{ends}}";
const DND_REST_DEFAULT = "the character is resting at the user's request{{age}}{{ends}}";

describe("createContextWordingSettings", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("defaults to an empty sparse object and persists only trimmed non-default overrides", () => {
    const storage = localStorageContextWordingStorage();
    const store = createContextWordingSettings({ storage });

    expect(store.get()).toEqual({});

    store.setField("cue_note", "  custom cue: {{context}}  ");
    expect(store.get()).toEqual({ cue_note: "custom cue: {{context}}" });
    expect(localStorage.getItem("yui.context-wording")).toBe(
      JSON.stringify({ cue_note: "custom cue: {{context}}" }),
    );

    // Blank or whitespace-only removes the override.
    store.setField("cue_note", "   \n  ");
    expect(store.get()).toEqual({});
    expect(localStorage.getItem("yui.context-wording")).toBe("{}");

    // Setting the exact default template also omits the key.
    store.setField("dnd_focus", `  ${DND_FOCUS_DEFAULT}  `);
    expect(store.get()).toEqual({});
    expect(localStorage.getItem("yui.context-wording")).toBe("{}");
  });

  it("sanitizes stored values on load by dropping non-strings, blanks, unknown keys, and default-equal values", () => {
    const storage = memoryStorage({
      cue_note: "  user note: {{context}} ",
      dnd_rest: DND_REST_DEFAULT,
      milestone: "   ",
      addressed: 42,
      unknown_key: "ignored",
    });

    const store = createContextWordingSettings({ storage });

    expect(store.get()).toEqual({ cue_note: "user note: {{context}}" });
  });

  it.each([
    null,
    [],
    "bad",
    123,
    true,
  ])("rejects non-plain-object stored value (%j) on reload without wiping in-memory state", (badValue) => {
    let raw: unknown = { cue_note: "custom: {{context}}" };
    const storage: PersistedStorage<ContextWordingOverrides> = {
      load: () => raw as ContextWordingOverrides | null,
      save: (next) => {
        raw = next;
      },
    };
    const store = createContextWordingSettings({ storage });
    expect(store.get()).toEqual({ cue_note: "custom: {{context}}" });

    raw = badValue;
    store.reloadFromStorage();

    expect(store.get()).toEqual({ cue_note: "custom: {{context}}" });
  });

  it("resetField omits one key and resetAll commits {} so peer stores clear cleanly on reloadFromStorage", () => {
    const storeA = createContextWordingSettings({ storage: localStorageContextWordingStorage() });
    const storeB = createContextWordingSettings({ storage: localStorageContextWordingStorage() });
    const seen = vi.fn();
    storeB.subscribe(seen);

    storeA.setField("cue_note", "note: {{context}}");
    storeA.setField("waited_intro", "{{count}} waiting");
    storeB.reloadFromStorage();
    expect(storeB.get()).toEqual({
      cue_note: "note: {{context}}",
      waited_intro: "{{count}} waiting",
    });

    storeA.resetField("cue_note");
    expect(storeA.get()).toEqual({ waited_intro: "{{count}} waiting" });
    storeB.reloadFromStorage();
    expect(storeB.get()).toEqual({ waited_intro: "{{count}} waiting" });

    storeA.resetAll();
    expect(storeA.get()).toEqual({});
    expect(localStorage.getItem("yui.context-wording")).toBe("{}");

    storeB.reloadFromStorage();
    expect(storeB.get()).toEqual({});
    expect(seen).toHaveBeenCalledTimes(3);
  });

  it("ignores unknown keys passed to setField/resetField", () => {
    const store = createContextWordingSettings({ storage: memoryStorage() });
    const listener = vi.fn();
    store.subscribe(listener);

    store.setField("not_a_key" as ContextWordingKey, "hello");
    store.resetField("not_a_key" as ContextWordingKey);

    expect(store.get()).toEqual({});
    expect(listener).not.toHaveBeenCalled();
  });
});
