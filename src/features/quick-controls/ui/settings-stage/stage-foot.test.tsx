// @vitest-environment jsdom
/** Seam 6 tests: StageFoot renders the character's Mood line, expires at floor_at, and opens the reason dialog. */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createActiveMood } from "../../../../settings/mood/active-mood";
import {
  type ActiveMood,
  createMoodStore,
  type MoodStorage,
  type StoredMood,
} from "../../../../settings/mood/mood-store";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { createPetWindows } from "../../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../../settings/preset/preset-registry";
import { setLocale } from "../../../../ui/i18n";
import { createPanelShell } from "../panel-shell";
import { StageFoot } from "./stage-foot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REASON_80 =
  "Finished every review comment before lunch and the whole test suite turned green";

function memoryMoodStorage(): { storage: MoodStorage; writes: () => number } {
  let held: StoredMood | null = null;
  let count = 0;
  return {
    storage: {
      load: () => held,
      save: (value) => {
        held = value;
        count += 1;
      },
    },
    writes: () => count,
  };
}

function mountFoot(
  mood: {
    read(nowMs: number): ActiveMood | null;
    subscribe(cb: () => void): () => void;
  },
  container?: HTMLElement,
) {
  return render(
    <StageFoot
      presetRegistry={createPresetRegistry()}
      petWindows={createPetWindows()}
      boundId={null}
      onSettingsChanged={() => () => {}}
      mood={mood}
    />,
    container ? { container } : undefined,
  );
}

describe("StageFoot — Mood", () => {
  beforeEach(() => {
    setLocale("en");
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({ active: "default", list: [{ id: "default", name: "Yui" }] }),
    );
  });

  afterEach(() => {
    act(() => cleanup());
    vi.useRealTimers();
    localStorage.clear();
    setLocale("en");
    document.body.innerHTML = "";
  });

  it("shows no Mood button when idle and renders a button with the label and reason once active", () => {
    const { storage } = memoryMoodStorage();
    const store = createMoodStore({ storage });
    const moodSwitch = createFlagSettings(true);
    const mood = createActiveMood({
      store,
      enabled: () => moodSwitch.get().enabled,
      subscribeEnabled: moodSwitch.subscribe,
    });
    mountFoot(mood);

    expect(screen.queryByRole("button")).toBeNull();

    act(() => {
      store.set(
        {
          emotion_id: "happy",
          intensity: "medium",
          reason: "Finished the release checklist ahead of lunch",
        },
        Date.now(),
      );
    });

    const button = screen.queryByRole("button", {
      name: "Happy, Finished the release checklist ahead of lunch",
    });
    expect(button).not.toBeNull();
    expect(button!.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button!.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows the Mood's label on the plate and keeps its reason for the popover", () => {
    mountFoot({
      read: () => ({
        emotion_id: "happy",
        band: "medium",
        reason: "Quiet rain outside",
        updated_at: 1000,
        floor_at: Date.now() + 60_000,
      }),
      subscribe: () => () => {},
    });

    expect(screen.queryByText("Happy")?.tagName).toBe("SPAN");
    expect(screen.queryByText("Quiet rain outside")).toBeNull();
  });

  it("removes the Mood button when the reader notifies with null", () => {
    let current: ActiveMood | null = {
      emotion_id: "happy",
      band: "medium",
      reason: "Quiet rain outside",
      updated_at: 1000,
      floor_at: 10_000_000,
    };
    const listeners = new Set<() => void>();
    mountFoot({
      read: () => current,
      subscribe: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    });

    expect(screen.queryByRole("button", { name: "Happy, Quiet rain outside" })).not.toBeNull();

    act(() => {
      current = null;
      for (const cb of listeners) cb();
    });

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("removes the Mood button at floor_at without writing to storage", () => {
    vi.useFakeTimers();
    const t0 = 1_000_000;
    vi.setSystemTime(t0);
    const { storage, writes } = memoryMoodStorage();
    const store = createMoodStore({ storage });
    const moodSwitch = createFlagSettings(true);
    const active = store.set(
      { emotion_id: "embarrassed", intensity: "low", reason: "Spilled tea on the desk" },
      t0,
    );
    expect(writes()).toBe(1);

    mountFoot(
      createActiveMood({
        store,
        enabled: () => moodSwitch.get().enabled,
        subscribeEnabled: moodSwitch.subscribe,
      }),
    );

    expect(
      screen.queryByRole("button", { name: "A little embarrassed, Spilled tea on the desk" }),
    ).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(active.floor_at - t0);
    });

    expect(screen.queryByRole("button")).toBeNull();
    expect(writes()).toBe(1);
  });

  it("opens a dialog with the whole 80-character reason and closes on Escape returning focus", async () => {
    expect(REASON_80).toHaveLength(80);
    const { storage } = memoryMoodStorage();
    const store = createMoodStore({ storage });
    const moodSwitch = createFlagSettings(true);
    store.set({ emotion_id: "happy", intensity: "medium", reason: REASON_80 }, Date.now());

    mountFoot(
      createActiveMood({
        store,
        enabled: () => moodSwitch.get().enabled,
        subscribeEnabled: moodSwitch.subscribe,
      }),
    );

    const button = screen.queryByRole("button", { name: `Happy, ${REASON_80}` });
    expect(button).not.toBeNull();

    button!.focus();
    await act(async () => {
      fireEvent.click(button!);
    });

    const dialog = screen.queryByRole("dialog");
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain("Happy");
    expect(dialog!.textContent).toContain(REASON_80);
    expect(button!.getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? dialog!, { key: "Escape" });
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button!.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  it("the first Escape closes the Mood popover and leaves Settings open; the next closes the window", async () => {
    const closeWindow = vi.fn();
    const onClose = vi.fn();
    const root = document.body.appendChild(document.createElement("div"));
    const shell = createPanelShell({ root, closeWindow, onOpen: () => {}, onClose });
    shell.open();
    const { storage } = memoryMoodStorage();
    const store = createMoodStore({ storage });
    const moodSwitch = createFlagSettings(true);
    store.set({ emotion_id: "happy", intensity: "medium", reason: REASON_80 }, Date.now());

    mountFoot(
      createActiveMood({
        store,
        enabled: () => moodSwitch.get().enabled,
        subscribeEnabled: moodSwitch.subscribe,
      }),
      root,
    );

    const button = screen.queryByRole("button", { name: `Happy, ${REASON_80}` });
    expect(button).not.toBeNull();

    await act(async () => {
      fireEvent.click(button!);
    });
    expect(screen.queryByRole("dialog")).not.toBeNull();

    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? button!, { key: "Escape", bubbles: true });
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(closeWindow).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.keyDown(button!, { key: "Escape", bubbles: true });
    });

    expect(closeWindow).toHaveBeenCalledTimes(1);
    shell.dispose();
  });

  it("re-arms the floor timer when it fires 1 ms early and removes the Mood line on the final millisecond", () => {
    vi.useFakeTimers();
    const t0 = 1_000_000;
    vi.setSystemTime(t0);
    const { storage } = memoryMoodStorage();
    const store = createMoodStore({ storage });
    const moodSwitch = createFlagSettings(true);
    const active = store.set(
      { emotion_id: "embarrassed", intensity: "low", reason: "Spilled tea on the desk" },
      t0,
    );

    mountFoot(
      createActiveMood({
        store,
        enabled: () => moodSwitch.get().enabled,
        subscribeEnabled: moodSwitch.subscribe,
      }),
    );

    // Shift wall clock back 1 ms so the armed timeout runs at floor_at - 1 ms.
    vi.setSystemTime(t0 - 1);
    act(() => {
      vi.advanceTimersByTime(active.floor_at - t0);
    });

    expect(Date.now()).toBe(active.floor_at - 1);
    expect(
      screen.queryByRole("button", { name: "A little embarrassed, Spilled tea on the desk" }),
    ).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(Date.now()).toBe(active.floor_at);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders the label alone with no button or popover when the stored reason is empty", () => {
    const { storage } = memoryMoodStorage();
    const store = createMoodStore({ storage });
    const moodSwitch = createFlagSettings(true);
    store.set({ emotion_id: "happy", intensity: "medium", reason: "" }, Date.now());

    mountFoot(
      createActiveMood({
        store,
        enabled: () => moodSwitch.get().enabled,
        subscribeEnabled: moodSwitch.subscribe,
      }),
    );

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("Happy")).not.toBeNull();
  });
});
