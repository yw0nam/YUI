// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleMotionSettings } from "../../../../settings/avatar/idle-motion-settings";
import { setLocale } from "../../../i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const IDLE_POOL = {
  vrma_path: "/motions/calm.vrma",
  variants: [
    "/motions/calm.vrma",
    "/motions/idle_01.vrma",
    "/motions/idle_04.vrma",
    "/motions/idle_12.vrma",
  ],
};

describe("createQuickControls — idle motion section", () => {
  let mount: HTMLElement;
  let idleMotionSettings: ReturnType<typeof createIdleMotionSettings>;
  let qc: ReturnType<typeof createQuickControls>;

  const build = (getIdlePool: () => typeof IDLE_POOL | undefined = () => IDLE_POOL) =>
    createQuickControls({
      ...defaultQcArgs(mount),
      idleMotionSettings,
      getIdlePool,
    });

  const switches = () =>
    Array.from(qc.el.querySelectorAll<HTMLButtonElement>(".yui-motions .yui-switch"));

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    setLocale("ko");
    mount = document.createElement("div");
    document.body.appendChild(mount);
    idleMotionSettings = createIdleMotionSettings();
  });

  afterEach(() => {
    act(() => qc?.dispose());
    mount.remove();
    vi.restoreAllMocks();
    setLocale("en");
  });

  it("renders one row per idle variant, in catalog order", () => {
    qc = build();
    qc.open();
    expect(switches().map((s) => s.getAttribute("aria-label"))).toEqual([
      "calm",
      "idle_01",
      "idle_04",
      "idle_12",
    ]);
  });

  it("labels each row with the variant file stem and adds no subtitle but the baseline's", () => {
    qc = build();
    qc.open();
    const labels = Array.from(
      qc.el.querySelectorAll<HTMLElement>(".yui-motions .yui-row__label"),
    ).map((el) => el.textContent);
    expect(labels).toEqual(["calm", "idle_01", "idle_04", "idle_12"]);
    expect(qc.el.querySelectorAll(".yui-motions .yui-row__sub")).toHaveLength(1);
  });

  it("locks the baseline variant on — disabled switch, aria-checked true", () => {
    qc = build();
    qc.open();
    const baseline = switches()[0]!;
    expect(baseline.getAttribute("aria-label")).toBe("calm");
    expect(baseline.disabled).toBe(true);
    expect(baseline.getAttribute("aria-checked")).toBe("true");
    expect(baseline.closest(".yui-row")!.querySelector(".yui-row__sub")!.textContent).toBe(
      "항상 켜짐",
    );
  });

  it("clicking the baseline switch cannot disable it", () => {
    qc = build();
    qc.open();
    act(() => switches()[0]!.click());
    expect(idleMotionSettings.get().disabled).toEqual([]);
    expect(switches()[0]!.getAttribute("aria-checked")).toBe("true");
  });

  it("toggling a variant off writes it to the store and reflects in the DOM", () => {
    qc = build();
    qc.open();
    act(() => switches()[2]!.click());
    expect(idleMotionSettings.get().disabled).toEqual(["/motions/idle_04.vrma"]);
    expect(switches()[2]!.getAttribute("aria-checked")).toBe("false");
  });

  it("toggling a variant back on clears it from the store", () => {
    qc = build();
    qc.open();
    act(() => switches()[2]!.click());
    act(() => switches()[2]!.click());
    expect(idleMotionSettings.get().disabled).toEqual([]);
    expect(switches()[2]!.getAttribute("aria-checked")).toBe("true");
  });

  it("keeps the toggled switch focused — a rebuild would drop keyboard focus mid-interaction", () => {
    qc = build();
    qc.open();
    const sw = switches()[2]!;
    sw.focus();
    act(() => sw.click());
    expect(switches()[2]).toBe(sw); // same node, updated in place
    expect(document.activeElement).toBe(sw);
  });

  it("reflects a store change made elsewhere (cross-window broadcast)", () => {
    qc = build();
    qc.open();
    act(() => idleMotionSettings.setEnabled("/motions/idle_12.vrma", false));
    expect(switches()[3]!.getAttribute("aria-checked")).toBe("false");
  });

  it("hides the section while the motion catalog is unavailable", () => {
    qc = build(() => undefined);
    qc.open();
    expect(switches()).toEqual([]);
    expect(qc.el.querySelector<HTMLElement>(".yui-idle-motion")!.hidden).toBe(true);
  });
});
