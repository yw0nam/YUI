// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleMotionSettings } from "../../../../settings/avatar/idle-motion-settings";
import { setLocale } from "../../../i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const clips = (names: string[]) => names.map((name) => `/motions/${name}.vrma`);

const IDLE_POOL = {
  vrma_path: "/motions/calm.vrma",
  variants: clips(["calm", "idle_01", "idle_04", "idle_12"]),
  closeness_variants: {
    closer: clips([
      "idle_14",
      "idle_04",
      "idle_13",
      "idle_07",
      "idle_01",
      "idle_06",
      "calm",
      "idle_02",
      "idle_03",
      "idle_09",
      "idle_10",
      "idle_12",
      "idle_05",
      "hi_01",
      "hi_02",
      "stretch",
    ]),
    distant: clips(["idle_14", "calm", "stretch", "idle_01", "idle_10"]),
  },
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

  const groups = () =>
    Array.from(qc.el.querySelectorAll<HTMLDetailsElement>(".yui-idle-motion details"));
  const group = (label: string) =>
    groups().find((el) => el.querySelector("summary")?.textContent?.includes(label));
  const switchesIn = (label: string) =>
    Array.from(group(label)?.querySelectorAll<HTMLButtonElement>(".yui-switch") ?? []);
  const switches = () => switchesIn("보통");
  const open = async (label: string) => {
    await act(async () => {
      group(label)!.querySelector("summary")!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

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
    const labels = Array.from(group("보통")!.querySelectorAll(".yui-row__label")).map(
      (el) => el.textContent,
    );
    expect(labels).toEqual(["calm", "idle_01", "idle_04", "idle_12"]);
    expect(group("보통")!.querySelectorAll(".yui-row__sub")).toHaveLength(1);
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

  it("lists the three closeness groups closed, with every clip's row already in the DOM", () => {
    qc = build();
    qc.open();
    expect(groups().map((el) => el.querySelector(".yui-express__name")?.textContent)).toEqual([
      "가까움",
      "보통",
      "멀어짐",
    ]);
    expect(groups().map((el) => el.open)).toEqual([false, false, false]);
    expect(groups().map((el) => el.querySelectorAll(".yui-row").length)).toEqual([16, 4, 5]);
  });

  it("opens one group at a time", async () => {
    qc = build();
    qc.open();
    expect(groups()).toHaveLength(3);
    await open("가까움");
    expect(groups().map((el) => el.open)).toEqual([true, false, false]);
    await open("보통");
    expect(groups().map((el) => el.open)).toEqual([false, true, false]);
  });

  it("keeps a clip's switch one setting across the groups that list it, with each group's count", () => {
    qc = build();
    qc.open();
    const counts = () => groups().map((el) => el.querySelector(".yui-express__count")?.textContent);
    expect(counts()).toEqual(["16/16 켜짐", "4/4 켜짐", "5/5 켜짐"]);

    const stretch = (label: string) =>
      switchesIn(label).find((el) => el.getAttribute("aria-label") === "stretch")!;
    act(() => stretch("가까움").click());

    expect(stretch("멀어짐").getAttribute("aria-checked")).toBe("false");
    expect(counts()).toEqual(["15/16 켜짐", "4/4 켜짐", "4/5 켜짐"]);
  });

  it("locks calm on, first and always on, in every group", () => {
    qc = build();
    qc.open();
    expect(groups()).toHaveLength(3);
    for (const label of ["가까움", "보통", "멀어짐"]) {
      const first = group(label)!.querySelector<HTMLElement>(".yui-row")!;
      expect(first.querySelector(".yui-row__label")!.textContent).toBe("calm");
      expect(first.querySelector(".yui-row__sub")!.textContent).toBe("항상 켜짐");
      const sw = first.querySelector<HTMLButtonElement>(".yui-switch")!;
      expect(sw.disabled).toBe(true);
      expect(sw.getAttribute("aria-checked")).toBe("true");
    }
  });

  it("hides the section while the motion catalog is unavailable", () => {
    qc = build(() => undefined);
    qc.open();
    expect(switches()).toEqual([]);
    expect(qc.el.querySelector<HTMLElement>(".yui-idle-motion")!.hidden).toBe(true);
  });
});
