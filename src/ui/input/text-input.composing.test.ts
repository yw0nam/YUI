// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTextInput } from "./text-input";

describe("composing — content-free typing state", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  type ComposingSetup = {
    input: ReturnType<typeof createTextInput>;
    field: HTMLTextAreaElement;
    events: boolean[];
    type(value: string): void;
    dispose(): void;
  };

  function setup(options: { keepOpen?: boolean } = {}): ComposingSetup {
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const input = createTextInput(
      { mount, images: false, pop: false, ...(options.keepOpen ? { keepOpen: true } : {}) },
      { liftAboveInput() {}, resetPosition() {} },
    );
    const events: boolean[] = [];
    expect(typeof input.onComposingChange).toBe("function");
    input.onComposingChange((on) => events.push(on));
    let disposed = false;
    return {
      input,
      field: input.field,
      events,
      type(value: string) {
        input.field.value = value;
        input.field.dispatchEvent(new Event("input", { bubbles: true }));
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        input.dispose();
        mount.remove();
      },
    };
  }

  it("emits one true per session and false 3000 ms after the last non-empty input", () => {
    const t = setup();
    try {
      t.type("h");
      t.type("hi");
      expect(t.events).toEqual([true]);
      vi.advanceTimersByTime(2999);
      expect(t.events).toEqual([true]);
      const ime = new Event("input", { bubbles: true });
      Object.defineProperty(ime, "isComposing", { value: true });
      t.field.value = "hio";
      t.field.dispatchEvent(ime);
      vi.advanceTimersByTime(2999);
      expect(t.events).toEqual([true]);
      vi.advanceTimersByTime(1);
      expect(t.events).toEqual([true, false]);
    } finally {
      t.dispose();
    }
  });

  it("stays silent on empty input and lets the idle timer expire without an early false", () => {
    const t = setup();
    try {
      t.type("   ");
      vi.advanceTimersByTime(4000);
      expect(t.events).toEqual([]);
      t.type("hi");
      vi.advanceTimersByTime(1000);
      t.type("");
      vi.advanceTimersByTime(1999);
      expect(t.events).toEqual([true]);
      vi.advanceTimersByTime(1);
      expect(t.events).toEqual([true, false]);
    } finally {
      t.dispose();
    }
  });

  it("clears on blur", () => {
    const t = setup();
    try {
      t.type("hi");
      t.field.dispatchEvent(new FocusEvent("blur"));
      expect(t.events).toEqual([true, false]);
      vi.advanceTimersByTime(3000);
      expect(t.events).toEqual([true, false]);
    } finally {
      t.dispose();
    }
  });

  it("clears when a submit empties the field and keeps composing on a refused submit", () => {
    const t = setup();
    try {
      t.input.onSubmit(() => {});
      t.input.interceptSubmit(() => "refused");
      t.type("hi");
      t.input.form.dispatchEvent(new Event("submit", { cancelable: true }));
      expect(t.field.value).toBe("hi");
      expect(t.events).toEqual([true]);
      t.input.interceptSubmit(() => false);
      t.input.form.dispatchEvent(new Event("submit", { cancelable: true }));
      expect(t.field.value).toBe("");
      expect(t.events).toEqual([true, false]);
    } finally {
      t.dispose();
    }
  });

  it.each([
    ["takeDraft", (t: ComposingSetup): void => void t.input.takeDraft()],
    ["dismiss", (t: ComposingSetup): void => t.input.dismissInput()],
  ] as const)("clears on %s", (_name, clear) => {
    const t = setup();
    try {
      t.type("hi");
      clear(t);
      expect(t.events).toEqual([true, false]);
    } finally {
      t.dispose();
    }
  });

  it("clears on Escape in the always-open composer", () => {
    const t = setup({ keepOpen: true });
    try {
      t.type("hi");
      t.field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(t.events).toEqual([true, false]);
      expect(t.field.value).toBe("hi");
    } finally {
      t.dispose();
    }
  });

  it("clears on dispose", () => {
    const t = setup();
    try {
      t.type("hi");
      t.input.dispose();
      expect(t.events).toEqual([true, false]);
    } finally {
      t.dispose();
    }
  });

  it("ignores programmatic summonInput(draft) and restoreInput", () => {
    const t = setup();
    try {
      t.input.summonInput({ text: "draft", images: [] });
      vi.advanceTimersByTime(3000);
      expect(t.events).toEqual([]);
    } finally {
      t.dispose();
    }
    const u = setup();
    try {
      u.input.summonInput();
      u.input.restoreInput("back", []);
      expect(u.field.value).toBe("back");
      vi.advanceTimersByTime(3000);
      expect(u.events).toEqual([]);
    } finally {
      u.dispose();
    }
  });
});
