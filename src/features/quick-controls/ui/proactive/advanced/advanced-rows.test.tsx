// @vitest-environment jsdom
// The Talk first Advanced rows at the panel's public entry: the wait, presence and hourly limits.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGuardrailsSettings } from "../../../../../settings/backend/guardrails-settings";
import {
  createPresenceStore,
  createProactiveGapStore,
} from "../../../../../settings/settings-stores";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { countSubscriptions, defaultQcArgs } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Deps = Partial<Parameters<typeof createQuickControls>[0]>;

const memoryValueStorage = () => {
  let value: { value: number } | null = null;
  return {
    load: () => value,
    save: (next: { value: number }) => {
      value = next;
    },
  };
};

const RATE_LIMIT_DEFAULTS = {
  tier2_max: 24,
  urgent_max: 120,
  addressed_chain_max: 2,
};

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(() => {
  let rafId = 0;
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return ++rafId;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
  localStorage.clear();
  setLocale("en");
  document.body.innerHTML = "<div></div>";
});

afterEach(() => {
  act(() => qc?.dispose());
  qc = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function advancedDeps() {
  return {
    proactiveGapSettings: createProactiveGapStore(memoryValueStorage()),
    presenceSettings: createPresenceStore(memoryValueStorage()),
    rateLimitSettings: createGuardrailsSettings(),
    getRateLimitDefaults: () => RATE_LIMIT_DEFAULTS,
  };
}
type AdvancedDeps = ReturnType<typeof advancedDeps>;

function build(deps: Deps = {}) {
  const mount = document.body.firstElementChild as HTMLElement;
  qc = createQuickControls({ ...defaultQcArgs(mount), ...deps });
  qc.open({ page: "talk" });
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-talk")!;
  const fold = panel.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold");
  fold?.querySelector("summary")?.click();
  return { panel, fold, el: qc.el };
}

/** Types into a number field and blurs it, the commit path its rows share. */
function typeAndBlur(input: HTMLInputElement | null | undefined, value: string) {
  if (!input) return;
  act(() => input.focus());
  fireEvent.change(input, { target: { value } });
  act(() => input.blur());
}

const FIELDS = [
  {
    name: "the wait after a conversation",
    id: "#yui-pacer-gap",
    read: (d: AdvancedDeps) => d.proactiveGapSettings.get().value,
    initial: 600_000,
    shown: "10",
    typed: "25",
    committed: 1_500_000,
    external: (d: AdvancedDeps) => d.proactiveGapSettings.set(1_800_000),
    externalShown: "30",
    outOfRange: "200",
  },
  {
    name: "presence",
    id: "#yui-presence",
    read: (d: AdvancedDeps) => d.presenceSettings.get().value,
    initial: 180_000,
    shown: "180",
    typed: "300",
    committed: 300_000,
    external: (d: AdvancedDeps) => d.presenceSettings.set(60_000),
    externalShown: "60",
    outOfRange: "5",
  },
  {
    name: "an hourly limit",
    id: "#yui-rate-tier2",
    read: (d: AdvancedDeps) => d.rateLimitSettings.get().tier2_max,
    initial: 0,
    shown: "24",
    typed: "30",
    committed: 30,
    external: (d: AdvancedDeps) => d.rateLimitSettings.set({ tier2_max: 50 }),
    externalShown: "50",
    outOfRange: "1000",
  },
];

function buildFields() {
  const deps = advancedDeps();
  const { panel } = build(deps);
  return { deps, panel };
}

describe("Talk first Advanced rows", () => {
  it.each(FIELDS)("commits $name on blur, converted", ({ id, read, shown, typed, committed }) => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>(id);
    expect(input?.value).toBe(shown);

    typeAndBlur(input, typed);
    expect(read(deps)).toBe(committed);
    expect(input?.value).toBe(typed);
  });

  it.each(FIELDS)("does not commit $name on each keystroke", ({
    id,
    read,
    initial,
    shown,
    typed,
    committed,
  }) => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>(id);
    expect(input?.value).toBe(shown);
    if (!input) return;
    act(() => input.focus());
    for (const partial of [typed.slice(0, 1), typed]) {
      fireEvent.change(input, { target: { value: partial } });
    }
    expect(read(deps)).toBe(initial);

    act(() => input.blur());
    expect(read(deps)).toBe(committed);
  });

  it.each(FIELDS)("follows an outside change of $name", ({ id, external, externalShown }) => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>(id);

    act(() => external(deps));
    expect(input?.value).toBe(externalShown);
  });

  it.each(FIELDS)("snaps an out-of-range $name back on change", ({
    id,
    read,
    initial,
    shown,
    outOfRange,
  }) => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>(id);
    expect(input?.value).toBe(shown);
    typeAndBlur(input, outOfRange);

    expect(read(deps)).toBe(initial);
    expect(input?.value).toBe(shown);
  });

  // 0 is the off position, not a rejected value: the pacer holds nothing at that setting.
  it("commits 0 from the wait after a conversation, turning the pacer off", () => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>("#yui-pacer-gap");
    expect(input?.value).toBe("10");
    typeAndBlur(input, "0");

    expect(deps.proactiveGapSettings.get().value).toBe(0);
    expect(input?.value).toBe("0");
  });

  it("shows the value it kept at once when Enter commits an out-of-range wait", () => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>("#yui-pacer-gap");
    expect(input?.value).toBe("10");
    if (!input) return;
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "500" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(deps.proactiveGapSettings.get().value).toBe(600_000);
    expect(input.value).toBe("10");
  });

  it("keeps a focused edit through an outside change, then commits it", () => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>("#yui-presence");
    expect(input?.value).toBe("180");
    if (!input) return;
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "300" } });
    act(() => deps.presenceSettings.set(60_000));
    expect(input.value).toBe("300");

    act(() => input.blur());
    expect(deps.presenceSettings.get().value).toBe(300_000);
    expect(input.value).toBe("300");
  });

  it("shows a stored presence at its raw seconds", () => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>("#yui-presence");
    expect(input?.value).toBe("180");
    act(() => deps.presenceSettings.set(180_500));

    expect(input?.value).toBe("180.5");
  });

  it("shows an outside change at once in a focused field the user has not typed in", () => {
    const { deps, panel } = buildFields();
    const input = panel.querySelector<HTMLInputElement>("#yui-presence");
    expect(input?.value).toBe("180");
    if (!input) return;
    act(() => input.focus());
    act(() => deps.presenceSettings.set(60_000));
    expect(input.value).toBe("60");

    act(() => input.blur());
    expect(deps.presenceSettings.get().value).toBe(60_000);
    expect(input.value).toBe("60");
  });

  it.each([
    ["proactiveGapSettings", [false, true, true]],
    ["presenceSettings", [true, false, true]],
    ["rateLimitSettings", [true, true, false]],
  ] as const)("renders no row without %s", (absent, present) => {
    const deps: Partial<AdvancedDeps> = advancedDeps();
    delete deps[absent as keyof AdvancedDeps];
    const { panel } = build(deps);
    expect(
      ["#yui-pacer-gap", "#yui-presence", "#yui-rate-tier2"].map(
        (id) => panel.querySelector(id) !== null,
      ),
    ).toEqual(present);
  });

  it("clears a cap's override when its field is emptied and shows the default", () => {
    const deps = advancedDeps();
    deps.rateLimitSettings.set({ tier2_max: 30 });
    const { panel } = build(deps);
    const input = panel.querySelector<HTMLInputElement>("#yui-rate-tier2");

    expect(input?.value).toBe("30");
    typeAndBlur(input, "");

    expect(deps.rateLimitSettings.get().tier2_max).toBe(0);
    expect(input?.value).toBe("24");
  });

  it("lists the hourly limits speaking up first, urgent apart, then character replies, without subs", () => {
    const { panel } = buildFields();
    const rows = [...panel.querySelectorAll<HTMLInputElement>("[id^='yui-rate-']")].map(
      (input) => ({
        id: input.id,
        label: input.closest(".yui-row")?.querySelector(".yui-row__label")?.textContent,
        subs: input.closest(".yui-row")?.querySelectorAll(".yui-row__sub").length,
      }),
    );
    expect(rows).toEqual([
      { id: "yui-rate-tier2", label: "Max times she speaks up per hour", subs: 0 },
      { id: "yui-rate-urgent", label: "Max urgent signal turns per hour", subs: 0 },
      { id: "yui-rate-addressed", label: "Max replies between characters", subs: 0 },
    ]);
  });

  it("releases every subscription of its stores and stops committing on dispose", () => {
    const deps = advancedDeps();
    const counts = [deps.proactiveGapSettings, deps.presenceSettings, deps.rateLimitSettings].map(
      countSubscriptions,
    );
    const { panel } = build(deps);
    const input = panel.querySelector<HTMLInputElement>("#yui-pacer-gap");
    expect(input).not.toBeNull();
    if (!input) return;

    act(() => qc?.dispose());
    qc = undefined;
    fireEvent.change(input, { target: { value: "25" } });
    act(() => input.blur());

    expect(counts.map(({ taken, released }) => [taken > 0, released === taken])).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ]);
    expect(deps.proactiveGapSettings.get().value).toBe(600_000);
  });
});
