// @vitest-environment jsdom
/**
 * qc-motions-section.test.tsx — the Character tab's motion rows through the createMotionsSection facade
 * and the tab that holds them: custom motions import/rename/delete, one-clip overrides, variant group
 * switches/add/remove, conversation agent switches, Play preview and away/closed gating.
 */

import { within } from "@testing-library/dom";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MotionRegistry } from "../../../contract/types";
import type { VrmaImportResult } from "../../../io/assets/vrma-import";
import type { MotionPreview } from "../../../io/bridge/settings-bridge";
import {
  createMotionSettings,
  type MotionSettings,
} from "../../../settings/avatar/motions/motion-settings";
import { createUserMotions, type UserMotions } from "../../../settings/avatar/motions/user-motions";
import { createPetWindows, isCharacterWindowOpen } from "../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../settings/preset/preset-registry";
import { TooltipHost } from "../../../ui/controls/tooltip";
import { setLocale } from "../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../quick-controls/ui/test-helpers";
import { type ClipFetch, createMotionsSection, type MotionPreviewGate } from "./motions-section";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BUILTIN_MOTIONS: MotionRegistry = {
  idle: {
    vrma_path: "/motions/calm.vrma",
    variants: ["/motions/calm.vrma", "/motions/idle_01.vrma"],
    closeness_variants: {
      closer: ["/motions/idle_14.vrma", "/motions/idle_04.vrma"],
      distant: ["/motions/idle_14.vrma", "/motions/calm.vrma"],
    },
    kind: "ambient",
    loop: true,
    priority: 0,
    interrupt_policy: "replace",
  },
  head_pat: {
    vrma_path: "/motions/idle_10.vrma",
    kind: "reactive",
    loop: true,
    priority: 80,
    interrupt_policy: "replace",
    broker_publish: false,
  },
  happy: {
    vrma_path: "/motions/happy.vrma",
    kind: "oneshot",
    loop: false,
    priority: 70,
    interrupt_policy: "replace",
  },
  idle_lively: {
    vrma_path: "/motions/idle_02.vrma",
    variants: ["/motions/idle_02.vrma", "/motions/idle_03.vrma"],
    kind: "oneshot",
    loop: false,
    priority: 70,
    interrupt_policy: "replace",
    broker_publish: true,
  },
  thinking: {
    vrma_path: "/motions/idle_04.vrma",
    kind: "state",
    loop: true,
    priority: 50,
    interrupt_policy: "ignore",
    broker_publish: false,
  },
};

function memStorage<T>(initial: T | null = null) {
  let stored: T | null = initial ? structuredClone(initial) : null;
  return {
    load: () => (stored ? structuredClone(stored) : null),
    save: (next: T) => {
      stored = structuredClone(next);
    },
  };
}

function fakeStepAside(initial = { manual: false, presentation: false }) {
  let state = { ...initial };
  const listeners = new Set<() => void>();
  const reader = {
    isAway: () => state.manual || state.presentation,
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return {
    reader,
    set(next: { manual: boolean; presentation: boolean }) {
      state = { ...next };
      act(() => {
        for (const cb of listeners) cb();
      });
    },
  };
}

const mounted: Array<{ unmount(): void }> = [];

function mountSection(opts?: {
  clips?: UserMotions["clips"];
  settings?: Partial<MotionSettings>;
  importVrmaFiles?: () => Promise<VrmaImportResult[]>;
  removeUserVrma?: (clipId: string) => Promise<void>;
  away?: { manual: boolean; presentation: boolean };
  editedPresetId?: string;
  openPetWindows?: string[];
  characterName?: string;
  fetchClip?: ClipFetch;
}) {
  setLocale("en");
  const userMotions = createUserMotions({
    storage: memStorage<UserMotions>({ clips: opts?.clips ?? [] }),
  });
  const motionSettings = createMotionSettings({
    storage: memStorage<MotionSettings>({
      clipOverrides: opts?.settings?.clipOverrides ?? {},
      addedVariants: opts?.settings?.addedVariants ?? {},
      disabledVariants: opts?.settings?.disabledVariants ?? {},
      agentDisabled: opts?.settings?.agentDisabled ?? [],
    }),
  });
  const presetRegistry = createPresetRegistry({
    storage: memStorage({
      active: "default",
      list: [
        { id: "default", name: "Yui" },
        { id: "mio", name: "Mio" },
      ],
    }),
  });
  const petWindows = createPetWindows({
    storage: memStorage({ open: opts?.openPetWindows ?? [] }),
  });
  const stepAside = fakeStepAside(opts?.away);
  const previews: MotionPreview[] = [];
  const importVrmaFiles = vi.fn(opts?.importVrmaFiles ?? (async () => []));
  const removeUserVrma = vi.fn(opts?.removeUserVrma ?? (async () => {}));
  const fetchClip = vi.fn<ClipFetch>(opts?.fetchClip ?? (async () => ({ ok: true })));

  const editedPresetId = opts?.editedPresetId ?? "default";
  const previewGate: MotionPreviewGate = {
    isAway: stepAside.reader.isAway,
    isWindowOpen: () =>
      isCharacterWindowOpen(editedPresetId, presetRegistry.get().active, petWindows.get()),
    subscribe(cb) {
      const offAway = stepAside.reader.subscribe(cb);
      const offPresets = presetRegistry.subscribe(cb);
      const offWindows = petWindows.subscribe(cb);
      return () => {
        offAway();
        offPresets();
        offWindows();
      };
    },
  };
  const renderSection = createMotionsSection({
    getBuiltInMotions: () => BUILTIN_MOTIONS,
    userMotions,
    motionSettings,
    importVrmaFiles,
    removeUserVrma,
    onPreview: (preview) => previews.push(preview),
    previewGate,
    characterName: () => opts?.characterName ?? "Yui",
    fetchClip,
  });

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => {
    root.render(<TooltipHost>{renderSection()}</TooltipHost>);
  });
  const handle = {
    unmount() {
      act(() => root.unmount());
      host.remove();
      userMotions.dispose();
      motionSettings.dispose();
      presetRegistry.dispose();
      petWindows.dispose();
    },
  };
  mounted.push(handle);
  return {
    host,
    view: within(host),
    userMotions,
    motionSettings,
    presetRegistry,
    petWindows,
    stepAside,
    previews,
    importVrmaFiles,
    removeUserVrma,
    fetchClip,
  };
}

/** Visible options inside an open Base UI Select popup. */
function shownSelectOptions(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')].filter(
    (o) => !o.closest("[hidden]"),
  );
}

async function pickSelectOption(trigger: HTMLElement, label: string) {
  await act(async () => {
    fireEvent.click(trigger);
  });
  const option = shownSelectOptions().find((o) => o.textContent === label);
  expect(option).not.toBeUndefined();
  await act(async () => {
    fireEvent.pointerDown(option!);
    fireEvent.click(option!);
  });
}

afterEach(() => {
  for (const item of mounted.splice(0)) item.unmount();
  document.body.innerHTML = "";
  setLocale("en");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("createMotionsSection", () => {
  /** Each row that opens in place, as its name and its value. */
  const rows = (host: HTMLElement) =>
    [...host.querySelectorAll(".yui-disclosure-row")].map((row) => [
      row.querySelector(".yui-row__label")?.textContent,
      row.querySelector(".yui-disclosure-row__value")?.textContent,
    ]);

  it("shows two rows with their values, imports valid clips and names refused files in a dismissable line", async () => {
    const { host, userMotions, importVrmaFiles } = mountSection({
      importVrmaFiles: async () => [
        { fileName: "wave_hi.vrma", clipId: "c1", destPath: "/data/motions/c1.vrma" },
        { fileName: "broken.glb", error: "not_vrma" },
        { fileName: "huge.vrma", error: "too_large" },
      ],
    });

    expect(rows(host)).toEqual([
      ["Places by situation", "All default"],
      ["Motion files", "None"],
    ]);
    expect(host.querySelector(".yui-motions__scope")?.textContent).toBe(
      "Applies to every character",
    );

    const addBtn = within(host).queryByRole("button", { name: "Add from file…" });
    expect(addBtn).not.toBeNull();

    await act(async () => {
      fireEvent.click(addBtn!);
    });

    expect(importVrmaFiles).toHaveBeenCalledOnce();
    expect(userMotions.current().clips).toEqual([
      { clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" },
    ]);
    expect(host.textContent).toContain("wave_hi");
    expect(rows(host)[1]).toEqual(["Motion files", "1"]);

    const alert = within(host).queryByRole("alert");
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("broken.glb");
    expect(alert?.textContent).toContain("huge.vrma");
    expect(alert?.querySelector('[data-icon="warn"]')?.getAttribute("width")).toBe("18");

    const dismiss = within(host).queryByRole("button", { name: "Dismiss error" });
    expect(dismiss).not.toBeNull();
    act(() => {
      fireEvent.click(dismiss!);
    });
    expect(within(host).queryByRole("alert")).toBeNull();
  });

  it("renames a custom motion inline, shows the conversation hint, and refuses empty or taken names", () => {
    const { host, userMotions } = mountSection({
      clips: [
        { clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" },
        { clipId: "c2", motionId: "spin", file: "/data/motions/c2.vrma" },
      ],
    });

    const renameBtn = within(host).queryByRole("button", { name: "Rename wave_hi" });
    expect(renameBtn).not.toBeNull();
    act(() => {
      fireEvent.click(renameBtn!);
    });

    const input = within(host).queryByRole("textbox", { name: "Custom motion name" });
    expect(input).not.toBeNull();
    expect(host.textContent).toContain("She picks it by this name in conversation.");

    // Refuses empty name and keeps the field open.
    act(() => {
      fireEvent.change(input!, { target: { value: "   " } });
      fireEvent.keyDown(input!, { key: "Enter" });
    });
    expect(within(host).queryByRole("textbox", { name: "Custom motion name" })).not.toBeNull();
    expect(within(host).queryByRole("alert")?.textContent).toBe(
      "Enter a name up to 40 characters.",
    );

    // Refuses a built-in or sibling motion id.
    act(() => {
      fireEvent.change(input!, { target: { value: "happy" } });
      fireEvent.keyDown(input!, { key: "Enter" });
    });
    expect(within(host).queryByRole("textbox", { name: "Custom motion name" })).not.toBeNull();
    expect(within(host).queryByRole("alert")?.textContent).toContain("happy");

    // Commits a valid new name.
    act(() => {
      fireEvent.change(input!, { target: { value: "greeting" } });
      fireEvent.keyDown(input!, { key: "Enter" });
    });
    expect(within(host).queryByRole("textbox", { name: "Custom motion name" })).toBeNull();
    expect(userMotions.current().clips[0]?.motionId).toBe("greeting");
  });

  it("arms delete with usage places, lapses after 4000 ms, and deletes the file before removing from the store", async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    const { host, userMotions, removeUserVrma } = mountSection({
      clips: [{ clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" }],
      settings: { clipOverrides: { head_pat: "c1" } },
      removeUserVrma: async (clipId) => {
        order.push(`file:${clipId}`);
      },
    });
    userMotions.subscribe(() => order.push("store"));

    const delBtn = within(host).queryByRole("button", { name: "Delete wave_hi" });
    expect(delBtn).not.toBeNull();

    // First click arms and shows where this character uses it.
    act(() => {
      fireEvent.click(delBtn!);
    });
    expect(within(host).queryByRole("button", { name: "Delete? wave_hi" })).not.toBeNull();
    expect(host.textContent).toContain("Head pat · Neutral");

    // 4000 ms lapse disarms.
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(within(host).queryByRole("button", { name: "Delete? wave_hi" })).toBeNull();

    // Arm again, then confirm.
    const armAgain = within(host).queryByRole("button", { name: "Delete wave_hi" });
    expect(armAgain).not.toBeNull();
    act(() => {
      fireEvent.click(armAgain!);
    });
    const confirmBtn = within(host).queryByRole("button", { name: "Delete? wave_hi" });
    expect(confirmBtn).not.toBeNull();
    await act(async () => {
      fireEvent.click(confirmBtn!);
    });

    expect(removeUserVrma).toHaveBeenCalledExactlyOnceWith("c1");
    expect(userMotions.current().clips).toEqual([]);
    expect(order).toEqual(["file:c1", "store"]);
  });

  it("keeps focus on the delete button as it turns from an icon to the text confirm and back", () => {
    vi.useFakeTimers();
    try {
      const { host } = mountSection({
        clips: [{ clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" }],
      });
      const delBtn = within(host).getByRole<HTMLButtonElement>("button", {
        name: "Delete wave_hi",
      });
      delBtn.focus();
      expect(document.activeElement).toBe(delBtn);

      act(() => {
        fireEvent.click(delBtn);
      });
      const confirmBtn = within(host).getByRole<HTMLButtonElement>("button", {
        name: "Delete? wave_hi",
      });
      expect(confirmBtn).not.toBe(delBtn);
      expect(document.activeElement).toBe(confirmBtn);

      act(() => {
        vi.advanceTimersByTime(4000);
      });
      const restored = within(host).getByRole<HTMLButtonElement>("button", {
        name: "Delete wave_hi",
      });
      expect(restored).toBe(confirmBtn);
      expect(document.activeElement).toBe(restored);

      act(() => {
        fireEvent.click(restored);
      });
      const secondConfirm = within(host).getByRole<HTMLButtonElement>("button", {
        name: "Delete? wave_hi",
      });
      expect(document.activeElement).toBe(secondConfirm);
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });
      expect(within(host).getByRole<HTMLButtonElement>("button", { name: "Delete wave_hi" })).toBe(
        secondConfirm,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("changes a one-clip place via Change, updates the group changed count, and plays the active clip", async () => {
    const { host, motionSettings, previews } = mountSection({
      clips: [{ clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" }],
    });

    const touchToggle = within(host).queryByRole("button", { name: /Touch/ });
    expect(touchToggle).not.toBeNull();
    act(() => {
      fireEvent.click(touchToggle!);
    });

    const changeSelect = within(host).queryByRole("combobox", {
      name: "Change clip for Head pat · Neutral",
    });
    expect(changeSelect).not.toBeNull();

    await pickSelectOption(changeSelect!, "wave_hi");
    expect(motionSettings.current().clipOverrides).toEqual({ head_pat: "c1" });
    expect(touchToggle?.textContent).toContain("1 changed");
    expect(rows(host)[0]).toEqual(["Places by situation", "1 changed"]);

    const playBtn = within(host).queryByRole("button", { name: "Play Head pat · Neutral" });
    expect(playBtn).not.toBeNull();
    act(() => {
      fireEvent.click(playBtn!);
    });
    expect(previews).toEqual([{ id: "head_pat", clip: "/data/motions/c1.vrma" }]);

    // Picking Default clears the override.
    await pickSelectOption(changeSelect!, "Default");
    expect(motionSettings.current().clipOverrides).toEqual({});
  });

  it("manages variant group switches, all-off fallback line, custom motion add/remove and member Play", async () => {
    const { host, motionSettings, previews } = mountSection({
      clips: [{ clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" }],
    });

    const idleGroup = within(host).queryByRole("button", { name: /Idle/ });
    expect(idleGroup).not.toBeNull();
    act(() => {
      fireEvent.click(idleGroup!);
    });

    const neutralToggle = within(host).queryByRole("button", { name: /Idle · Neutral/ });
    expect(neutralToggle).not.toBeNull();
    act(() => {
      fireEvent.click(neutralToggle!);
    });

    // Built-in members appear by file stem with switches and Play.
    const calmSwitch = within(host).queryByRole("switch", { name: "Include calm" });
    const idle01Switch = within(host).queryByRole("switch", { name: "Include idle_01" });
    expect(calmSwitch).not.toBeNull();
    expect(idle01Switch).not.toBeNull();

    const playCalm = within(host).queryByRole("button", { name: "Play calm" });
    expect(playCalm).not.toBeNull();
    act(() => {
      fireEvent.click(playCalm!);
    });
    expect(previews).toEqual([{ id: "idle", clip: "/motions/calm.vrma" }]);

    // Turning every member off writes disabledVariants and shows the default-clip fallback note.
    act(() => {
      fireEvent.click(calmSwitch!);
      fireEvent.click(idle01Switch!);
    });
    expect(motionSettings.current().disabledVariants.idle).toEqual([
      "/motions/calm.vrma",
      "/motions/idle_01.vrma",
    ]);
    expect(host.textContent).toContain("All clips are off. She plays the default clip (calm).");

    // Adding a custom motion puts it in the group with Remove.
    const addCustom = within(host).queryByRole("combobox", {
      name: "Add custom motion to Idle · Neutral",
    });
    expect(addCustom).not.toBeNull();
    await pickSelectOption(addCustom!, "wave_hi");
    expect(motionSettings.current().addedVariants.idle).toEqual(["c1"]);

    const removeCustom = within(host).queryByRole("button", {
      name: "Remove wave_hi from Idle · Neutral",
    });
    expect(removeCustom).not.toBeNull();
    act(() => {
      fireEvent.click(removeCustom!);
    });
    expect(motionSettings.current().addedVariants.idle).toBeUndefined();
  });

  it("toggles agent switches for built-in conversation motions and custom motions by clipId", () => {
    const { host, motionSettings } = mountSection({
      clips: [{ clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" }],
    });

    const convToggle = within(host).queryByRole("button", { name: /In conversation/ });
    expect(convToggle).not.toBeNull();
    act(() => {
      fireEvent.click(convToggle!);
    });

    const happySwitch = within(host).queryByRole("switch", {
      name: "Let her pick Happy in conversation",
    });
    const customSwitch = within(host).queryByRole("switch", {
      name: "Let her pick wave_hi in conversation",
    });
    expect(happySwitch).not.toBeNull();
    expect(customSwitch).not.toBeNull();

    act(() => {
      fireEvent.click(happySwitch!);
      fireEvent.click(customSwitch!);
    });
    expect(motionSettings.current().agentDisabled).toEqual(["happy", "c1"]);
  });

  it("disables Play with an inline note while stepped aside or while the character window is closed", () => {
    const { host, stepAside, previews } = mountSection({
      clips: [{ clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" }],
      away: { manual: true, presentation: false },
    });

    const playBtn = within(host).queryByRole("button", { name: "Play wave_hi" });
    expect(playBtn).not.toBeNull();
    expect((playBtn as HTMLButtonElement).disabled).toBe(true);
    expect(host.textContent).toContain("Yui stepped aside.");

    // Resuming re-enables Play.
    stepAside.set({ manual: false, presentation: false });
    expect((playBtn as HTMLButtonElement).disabled).toBe(false);
    act(() => {
      fireEvent.click(playBtn!);
    });
    expect(previews).toEqual([{ id: "wave_hi", clip: "/data/motions/c1.vrma" }]);

    // Editing a character with no open pet window disables Play with a closed-window notice.
    const closed = mountSection({
      clips: [{ clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" }],
      editedPresetId: "mio",
      openPetWindows: [],
      characterName: "Mio",
    });
    const closedPlay = within(closed.host).queryByRole("button", { name: "Play wave_hi" });
    expect(closedPlay).not.toBeNull();
    expect((closedPlay as HTMLButtonElement).disabled).toBe(true);
    expect(closed.host.textContent).toContain("Mio's window is closed.");
  });

  it("puts the motion rows in the Character tab's Advanced while the Movement tab renders neither Idle nor Express sections", () => {
    setLocale("en");
    const host = document.body.appendChild(document.createElement("div"));
    const userMotions = createUserMotions({ storage: memStorage<UserMotions>({ clips: [] }) });
    const motionSettings = createMotionSettings({ storage: memStorage<MotionSettings>() });
    const presetRegistry = createPresetRegistry({
      storage: memStorage({ active: "default", list: [{ id: "default", name: "Yui" }] }),
    });
    const petWindows = createPetWindows({ storage: memStorage({ open: [] }) });
    let qc!: ReturnType<typeof createQuickControls>;
    act(() => {
      qc = createQuickControls({
        ...defaultQcArgs(host),
        onResetViewpoint: vi.fn(),
        motionsSection: createMotionsSection({
          getBuiltInMotions: () => BUILTIN_MOTIONS,
          userMotions,
          motionSettings,
          importVrmaFiles: async () => [],
          removeUserVrma: async () => {},
          onPreview: vi.fn(),
          previewGate: {
            isAway: () => false,
            isWindowOpen: () => true,
            subscribe: () => () => {},
          },
          characterName: () => "Yui",
        }),
      });
    });
    mounted.push({
      unmount() {
        act(() => qc.dispose());
        userMotions.dispose();
        motionSettings.dispose();
        presetRegistry.dispose();
        petWindows.dispose();
        host.remove();
      },
    });
    act(() => {
      qc.open({ page: "character" });
    });

    const bodyPanel = qc.el.querySelector("#yui-panel-character");
    expect(bodyPanel?.querySelector(".yui-tabadvanced__fold .yui-motions")).not.toBeNull();

    const motionPanel = qc.el.querySelector("#yui-panel-movement");
    expect(motionPanel?.querySelector(".yui-idle-motion")).toBeNull();
    expect(motionPanel?.querySelector(".yui-express-motion")).toBeNull();
  });

  it("flags a missing custom motion on mount, disables its Play while keeping Delete, and shows a fallback line on places using it", async () => {
    const { host, previews, fetchClip } = mountSection({
      clips: [
        { clipId: "c1", motionId: "wave_hi", file: "/data/motions/c1.vrma" },
        { clipId: "c2", motionId: "spin", file: "/data/motions/c2.vrma" },
      ],
      settings: { clipOverrides: { head_pat: "c1" } },
      fetchClip: async (url) => {
        if (url === "/data/motions/c2.vrma") throw new Error("network error");
        return { ok: false };
      },
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchClip).toHaveBeenCalledWith("/data/motions/c1.vrma", { method: "HEAD" });
    expect(fetchClip).toHaveBeenCalledWith("/data/motions/c2.vrma", { method: "HEAD" });

    const c1Row = host.querySelector<HTMLElement>('[data-clip-id="c1"]');
    const c2Row = host.querySelector<HTMLElement>('[data-clip-id="c2"]');
    expect(c1Row).not.toBeNull();
    expect(c2Row).not.toBeNull();
    expect(c1Row?.textContent).toContain("File missing");
    expect(c2Row?.textContent).toContain("File missing");

    const c1Play = within(c1Row!).queryByRole("button", { name: "Play wave_hi" });
    const c1Delete = within(c1Row!).queryByRole("button", { name: "Delete wave_hi" });
    expect(c1Play).not.toBeNull();
    expect(c1Delete).not.toBeNull();
    expect((c1Play as HTMLButtonElement).disabled).toBe(true);
    expect((c1Delete as HTMLButtonElement).disabled).toBe(false);

    const c2Play = within(c2Row!).queryByRole("button", { name: "Play spin" });
    expect(c2Play).not.toBeNull();
    expect((c2Play as HTMLButtonElement).disabled).toBe(true);

    // The overridden place flags the missing file and previews the built-in default clip.
    const touchToggle = within(host).queryByRole("button", { name: /Touch/ });
    expect(touchToggle).not.toBeNull();
    act(() => {
      fireEvent.click(touchToggle!);
    });
    const headPatRow = host.querySelector<HTMLElement>('[data-motion-place="head_pat"]');
    expect(headPatRow).not.toBeNull();
    expect(headPatRow?.textContent).toContain("File missing · plays the default");

    const headPatPlay = within(headPatRow!).queryByRole("button", {
      name: "Play Head pat · Neutral",
    });
    expect(headPatPlay).not.toBeNull();
    expect((headPatPlay as HTMLButtonElement).disabled).toBe(false);
    act(() => {
      fireEvent.click(headPatPlay!);
    });
    expect(previews).toEqual([{ id: "head_pat", clip: "/motions/idle_10.vrma" }]);
  });

  it("checks newly imported clips with HEAD and flags one whose file is missing", async () => {
    const { host, fetchClip } = mountSection({
      importVrmaFiles: async () => [
        { fileName: "lost.vrma", clipId: "c9", destPath: "/data/motions/c9.vrma" },
      ],
      fetchClip: async () => ({ ok: false }),
    });

    const addBtn = within(host).queryByRole("button", { name: "Add from file…" });
    expect(addBtn).not.toBeNull();
    await act(async () => {
      fireEvent.click(addBtn!);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchClip).toHaveBeenCalledWith("/data/motions/c9.vrma", { method: "HEAD" });
    const row = host.querySelector<HTMLElement>('[data-clip-id="c9"]');
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain("File missing");
    const playBtn = within(row!).queryByRole("button", { name: "Play lost" });
    const deleteBtn = within(row!).queryByRole("button", { name: "Delete lost" });
    expect(playBtn).not.toBeNull();
    expect(deleteBtn).not.toBeNull();
    expect((playBtn as HTMLButtonElement).disabled).toBe(true);
    expect((deleteBtn as HTMLButtonElement).disabled).toBe(false);
  });
});
