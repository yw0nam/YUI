// @vitest-environment jsdom
/**
 * Spike #2272 (throwaway): does a locale switch reach a view the compiler memoized?
 *
 * Each facade renders in `en`, then `setLocale("ko")` runs while the mount stays up, then a
 * second facade is built fresh under `ko` as the ground truth. A label that still shows the
 * English of the first facade after the switch is a stale read.
 */

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/ui/chips/status-label.css", () => ({}));
vi.mock("../../src/ui/chips/signal-chips.css", () => ({}));
vi.mock("../../src/ui/chips/delegation-chip.css", () => ({}));
vi.mock("../../src/ui/input/text-input.css", () => ({}));
vi.mock("../../src/ui/commands/command-list.css", () => ({}));

import { createDelegationsStore } from "../../src/io/bridge/delegations/delegations-store";
import { createScreenshotSettings } from "../../src/settings/capture/screenshot-settings";
import { createDelegationChipSettings } from "../../src/settings/panels/delegation-chip-settings";
import { createDelegationChip } from "../../src/ui/chips/delegation-chip";
import { createSignalChips } from "../../src/ui/chips/signal-chips";
import { createSignalChipsModel } from "../../src/ui/chips/signal-chips-model";
import { createStatusLabel } from "../../src/ui/chips/status-label";
import { createVoiceInputStatus } from "../../src/ui/chips/voice-input-status";
import { createCommandList } from "../../src/ui/commands/command-list";
import { setLocale } from "../../src/ui/i18n";
import { createTextInput } from "../../src/ui/input/text-input";

const results: {
  facade: string;
  label: string;
  en: string;
  after: string;
  freshKo: string;
  stale: boolean;
}[] = [];

afterAll(() => {
  const flag = process.env.YUI_REACT_COMPILER === "1" ? "compiler" : "baseline";
  const out = resolve(`.any-subagent/spike-2272/locale-${flag}.json`);
  writeFileSync(out, `${JSON.stringify({ flag, results }, null, 2)}\n`);
});

function record(facade: string, label: string, en: string, after: string, freshKo: string): void {
  const stale = after !== freshKo;
  results.push({ facade, label, en, after, freshKo, stale });
}

beforeEach(() => {
  setLocale("en");
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return 1;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setLocale("en");
});

function textInputLabel(): {
  build: () => ReturnType<typeof createTextInput>;
  read: (t: ReturnType<typeof createTextInput>) => string;
} {
  return {
    build() {
      const mount = document.createElement("div");
      document.body.appendChild(mount);
      return createTextInput(
        { mount, images: true, pop: false },
        { liftAboveInput() {}, resetPosition() {} },
      );
    },
    read(input) {
      return input.form.querySelector(".yui-input__attach")?.getAttribute("aria-label") ?? "";
    },
  };
}

function statusLabel() {
  return {
    build() {
      const mount = document.createElement("div");
      document.body.appendChild(mount);
      const settings = createScreenshotSettings();
      settings.setEnabled(true);
      const label = createStatusLabel({ mount, voice: createVoiceInputStatus(), settings });
      label.showTool("bash");
      return label;
    },
    read(label: ReturnType<typeof createStatusLabel>) {
      return label.el.querySelector(".yui-status__capture")?.getAttribute("aria-label") ?? "";
    },
  };
}

function signalChips() {
  return {
    build() {
      const mount = document.createElement("div");
      document.body.appendChild(mount);
      const model = createSignalChipsModel({
        history: { records: () => [], subscribe: () => () => {} },
      });
      const chips = createSignalChips({ mount, model, collapsed: createDelegationChipSettings() });
      model.add({
        envelope: {
          source: "src1",
          event_type: "ci.failed",
          delivery: "urgent",
          event_id: "e1",
          occurred_at: 1,
          label: "label 1",
        },
        items: [{ run: 1 }],
      });
      return chips;
    },
    read(chips: ReturnType<typeof createSignalChips>) {
      return chips.el.querySelector(".yui-sigchip__open")?.getAttribute("aria-label") ?? "";
    },
  };
}

function delegationChip() {
  return {
    build() {
      const mount = document.createElement("div");
      mount.className = "yui-chip-column";
      const overlay = document.createElement("div");
      overlay.className = "yui-ui";
      overlay.appendChild(mount);
      document.body.appendChild(overlay);
      const store = createDelegationsStore({ now: () => 1 });
      store.replace([{ id: "d1", title: "work", started_at: 0, state: "running" }]);
      const state = {
        kind: "ready",
        chat_id: "yui-test",
        base_url: "http://127.0.0.1:8646",
      } as const;
      const subs = new Set<(s: typeof state) => void>();
      return createDelegationChip({
        mount,
        store,
        collapsed: createDelegationChipSettings(),
        pushState: {
          getState: () => state,
          onState() {
            return () => {};
          },
        },
        onOpenSettings() {},
        now: () => 1,
      });
    },
    read(chip: ReturnType<typeof createDelegationChip>) {
      // The list title is the one string the view renders itself, not the facade.
      return chip.el.querySelector(".yui-deleg__list-title")?.textContent ?? "";
    },
  };
}

function commandList() {
  return {
    build() {
      const mount = document.createElement("div");
      const field = document.createElement("textarea");
      mount.append(field);
      document.body.append(mount);
      return {
        list: createCommandList({
          field,
          mount,
          commands: () => [{ name: "status", description: "Session info", args: "" }],
        }),
        field,
      };
    },
    read(built: { list: ReturnType<typeof createCommandList>; field: HTMLTextAreaElement }) {
      built.field.value = "/";
      built.field.dispatchEvent(new Event("input"));
      return built.field.parentElement?.querySelector(".yui-cmd-list__group")?.textContent ?? "";
    },
  };
}

describe("locale switch reaches the drawn label", () => {
  const cases = [
    ["text-input", textInputLabel()],
    ["status-label", statusLabel()],
    ["signal-chips", signalChips()],
    ["delegation-chip", delegationChip()],
    ["command-list", commandList()],
  ] as const;

  for (const [name, probe] of cases) {
    it(`${name} redraws in ko`, () => {
      const first = probe.build();
      const en = probe.read(first);
      setLocale("ko");
      const after = probe.read(first);
      const second = probe.build();
      setLocale("ko");
      const freshKo = probe.read(second);
      record(name, "label", en, after, freshKo);
      // The probe's own job is to report; keep the suite green so both runs finish.
      expect(typeof en).toBe("string");
    });
  }
});
