// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFillerSettings,
  type FillerSettings,
} from "../../../../../settings/voice/filler-settings";
import { createVadSettings } from "../../../../../settings/voice/vad-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const qcs: ReturnType<typeof createQuickControls>[] = [];

afterEach(() => {
  act(() => {
    for (const qc of qcs.splice(0)) qc.dispose();
  });
  document.body.innerHTML = "";
});

/** A filler store hydrated from storage with the given settings. */
function seededFiller(
  settings: Omit<FillerSettings, "customEmotions"> &
    Partial<Pick<FillerSettings, "customEmotions">>,
) {
  let stored: FillerSettings = { customEmotions: {}, ...settings };
  return createFillerSettings({
    storage: {
      load: () => stored,
      save: (s) => {
        stored = s;
      },
    },
  });
}

describe("createQuickControls — thinking filler section", () => {
  let mount: HTMLElement;
  let vad: ReturnType<typeof createVadSettings>;

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    mount = document.createElement("div");
    document.body.appendChild(mount);
    vad = createVadSettings();
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    // Existing assertions pin Korean copy/selectors; render the panel in ko.
    setLocale("ko");
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    const qc = createQuickControls({
      ...defaultQcArgs(mount),
      vad,
      ...extra,
    });
    qcs.push(qc);
    return qc;
  }

  // ── Thinking filler section ──────────────────────────────────────────────────

  function makeFillerSettings(over?: { enabled?: boolean; language?: "ja" | "en" | "ko" }) {
    return seededFiller({ enabled: true, language: "ja", customPools: {}, ...over });
  }

  it("reflectFiller: enable toggle reflects initial enabled=true", () => {
    const fs = makeFillerSettings({ enabled: true });
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const sw = qc.el.querySelector<HTMLButtonElement>(".yui-filler .yui-filler-switch")!;
    expect(sw).not.toBeNull();
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });

  it("reflectFiller: enable toggle reflects initial enabled=false", () => {
    const fs = makeFillerSettings({ enabled: false });
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const sw = qc.el.querySelector<HTMLButtonElement>(".yui-filler .yui-filler-switch")!;
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  it("clicking the filler switch calls setEnabled with toggled value", () => {
    const fs = makeFillerSettings({ enabled: true });
    const spy = vi.spyOn(fs, "setEnabled");
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const sw = qc.el.querySelector<HTMLButtonElement>(".yui-filler .yui-filler-switch")!;
    act(() => sw.click());

    expect(spy).toHaveBeenCalledWith(false);
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  it("reflectFiller: language seg reflects initial language ja", () => {
    const fs = makeFillerSettings({ language: "ja" });
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const langSeg = qc.el.querySelector<HTMLElement>(".yui-filler .yui-filler-lang-seg")!;
    const btns = Array.from(langSeg.querySelectorAll<HTMLButtonElement>(".yui-seg__btn"));
    expect(btns[0].getAttribute("aria-checked")).toBe("true"); // ja
    expect(btns[1].getAttribute("aria-checked")).toBe("false"); // en
    expect(btns[2].getAttribute("aria-checked")).toBe("false"); // ko
  });

  it("reflectFiller: language seg reflects initial language en", () => {
    const fs = makeFillerSettings({ language: "en" });
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const langSeg = qc.el.querySelector<HTMLElement>(".yui-filler .yui-filler-lang-seg")!;
    const btns = Array.from(langSeg.querySelectorAll<HTMLButtonElement>(".yui-seg__btn"));
    expect(btns[1].getAttribute("aria-checked")).toBe("true"); // en
  });

  it("clicking a language segment calls setLanguage and reloads both textareas", () => {
    const fs = seededFiller({
      enabled: true,
      language: "ja",
      customPools: {
        ja: { first: ["うーん"], repeat: ["ええと"] },
        en: { first: ["Hmm..."], repeat: ["Still thinking..."] },
      },
    });
    const spy = vi.spyOn(fs, "setLanguage");
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const langSeg = qc.el.querySelector<HTMLElement>(".yui-filler .yui-filler-lang-seg")!;
    const btns = Array.from(langSeg.querySelectorAll<HTMLButtonElement>(".yui-seg__btn"));
    // click "en" (index 1)
    act(() => btns[1].click());

    expect(spy).toHaveBeenCalledWith("en");
    // both textareas should now show the en custom pool
    const first = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-first-textarea",
    )!;
    const repeat = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-repeat-textarea",
    )!;
    expect(first.value).toBe("Hmm...");
    expect(repeat.value).toBe("Still thinking...");
  });

  it("ArrowRight on the filler language seg moves selection, tabindex, and calls setLanguage", async () => {
    const fs = makeFillerSettings({ language: "ja" });
    const spy = vi.spyOn(fs, "setLanguage");
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const langSeg = qc.el.querySelector<HTMLElement>(".yui-filler .yui-filler-lang-seg")!;
    const btns = Array.from(langSeg.querySelectorAll<HTMLButtonElement>(".yui-seg__btn"));
    expect(btns[0].getAttribute("aria-checked")).toBe("true"); // ja
    expect(btns[0].tabIndex).toBe(0);

    act(() =>
      btns[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })),
    );
    await act(async () => {});

    expect(spy).toHaveBeenCalledWith("en");
    expect(btns[1].getAttribute("aria-checked")).toBe("true"); // en
    expect(btns[0].getAttribute("aria-checked")).toBe("false");
    expect(btns[1].tabIndex).toBe(0);
    expect(btns[0].tabIndex).toBe(-1);
  });

  it("editing the first-lines textarea calls setCustomPool with split first lines, preserving repeat", () => {
    const fs = seededFiller({
      enabled: true,
      language: "ja",
      customPools: { ja: { first: [], repeat: ["ええと"] } },
    });
    const spy = vi.spyOn(fs, "setCustomPool");
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const first = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-first-textarea",
    )!;
    first.value = "うーん\n\nそうだね\n";
    act(() => first.dispatchEvent(new Event("input", { bubbles: true })));

    // Empty lines stripped; order preserved; every other field's current (empty) value written alongside.
    expect(spy).toHaveBeenCalledWith("ja", {
      first: ["うーん", "そうだね"],
      sleep_talk: [],
      wake_light: [],
      wake_deep: [],
      repeat: ["ええと"],
      long_wait: [],
      timeout: [],
      unreachable: [],
      threads_open: [],
      threads_raise: [],
      ask_allow: [],
      ask_choose: [],
      ask_allow_interject: [],
      ask_choose_interject: [],
      resume: [],
      quit_confirm: [],
      tool: {},
    });
  });

  it("editing the repeat-lines textarea calls setCustomPool with split repeat lines, preserving first", () => {
    const fs = seededFiller({
      enabled: true,
      language: "ja",
      customPools: { ja: { first: ["うーん"], repeat: [] } },
    });
    const spy = vi.spyOn(fs, "setCustomPool");
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const repeat = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-repeat-textarea",
    )!;
    repeat.value = "ええと\n\nもう少し\n";
    act(() => repeat.dispatchEvent(new Event("input", { bubbles: true })));

    expect(spy).toHaveBeenCalledWith("ja", {
      first: ["うーん"],
      sleep_talk: [],
      wake_light: [],
      wake_deep: [],
      repeat: ["ええと", "もう少し"],
      long_wait: [],
      timeout: [],
      unreachable: [],
      threads_open: [],
      threads_raise: [],
      ask_allow: [],
      ask_choose: [],
      ask_allow_interject: [],
      ask_choose_interject: [],
      resume: [],
      quit_confirm: [],
      tool: {},
    });
  });

  it("clearing both textareas calls setCustomPool with empty lists", () => {
    const fs = makeFillerSettings({ language: "ja" });
    const spy = vi.spyOn(fs, "setCustomPool");
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const first = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-first-textarea",
    )!;
    first.value = "";
    act(() => first.dispatchEvent(new Event("input", { bubbles: true })));

    expect(spy).toHaveBeenCalledWith("ja", {
      first: [],
      sleep_talk: [],
      wake_light: [],
      wake_deep: [],
      repeat: [],
      long_wait: [],
      timeout: [],
      unreachable: [],
      threads_open: [],
      threads_raise: [],
      ask_allow: [],
      ask_choose: [],
      ask_allow_interject: [],
      ask_choose_interject: [],
      resume: [],
      quit_confirm: [],
      tool: {},
    });
  });

  it("reflectFiller syncs both textareas from customPools for current language on open", () => {
    const fs = seededFiller({
      enabled: true,
      language: "ko",
      customPools: { ko: { first: ["음…", "글쎄…"], repeat: ["아직…"] } },
    });
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const first = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-first-textarea",
    )!;
    const repeat = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-repeat-textarea",
    )!;
    expect(first.value).toBe("음…\n글쎄…");
    expect(repeat.value).toBe("아직…");
  });

  it("reflectFiller: both textareas are empty when customPools has no entry for the current language", () => {
    const fs = makeFillerSettings({ language: "en" }); // no customPools for en
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const first = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-first-textarea",
    )!;
    const repeat = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-repeat-textarea",
    )!;
    expect(first.value).toBe("");
    expect(repeat.value).toBe("");
  });

  it("external fillerSettings store change reflects in the UI while open", () => {
    const fs = makeFillerSettings({ enabled: true, language: "ja" });
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const sw = qc.el.querySelector<HTMLButtonElement>(".yui-filler .yui-filler-switch")!;
    act(() => fs.setEnabled(false));
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  // ── "More phrases" details (long_wait / timeout / unreachable / threads / tool) ─────────

  it("opens the language and all seventeen pools in the row, with no second fold", () => {
    const qc = buildQc({ fillerSettings: makeFillerSettings() });
    act(() => qc.open());

    const row = qc.el.querySelector<HTMLElement>(".yui-filler")!;
    expect(row.classList.contains("yui-disclosure-row")).toBe(true);
    expect(row.querySelector<HTMLDetailsElement>("details")!.open).toBe(false);
    expect(row.querySelector(".yui-more")).toBeNull();
    for (const cls of [
      ".yui-filler-first-textarea",
      ".yui-filler-sleep-talk-textarea",
      ".yui-filler-wake-light-textarea",
      ".yui-filler-wake-deep-textarea",
      ".yui-filler-repeat-textarea",
      ".yui-filler-long-wait-textarea",
      ".yui-filler-timeout-textarea",
      ".yui-filler-unreachable-textarea",
      ".yui-filler-threads-open-textarea",
      ".yui-filler-threads-raise-textarea",
      ".yui-filler-ask-allow-textarea",
      ".yui-filler-ask-choose-textarea",
      ".yui-filler-ask-allow-interject-textarea",
      ".yui-filler-ask-choose-interject-textarea",
      ".yui-filler-resume-textarea",
      ".yui-filler-quit-confirm-textarea",
      ".yui-filler-tool-textarea",
    ]) {
      expect(row.querySelector(cls)).not.toBeNull();
    }
  });

  it("draws the row's chevron as an inline svg", () => {
    const qc = buildQc({ fillerSettings: makeFillerSettings() });
    act(() => qc.open());

    const summary = qc.el
      .querySelector<HTMLDetailsElement>(".yui-filler details")!
      .querySelector("summary")!;
    expect(summary.querySelector("svg.yui-chevron")).not.toBeNull();
  });

  it("editing the long_wait/timeout/unreachable textareas writes every other current field alongside", () => {
    const fs = seededFiller({
      enabled: true,
      language: "ja",
      customPools: { ja: { first: ["うーん"], repeat: ["ええと"] } },
    });
    const spy = vi.spyOn(fs, "setCustomPool");
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const longWait = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-long-wait-textarea",
    )!;
    longWait.value = "まだかかりそう";
    act(() => longWait.dispatchEvent(new Event("input", { bubbles: true })));

    expect(spy).toHaveBeenCalledWith("ja", {
      first: ["うーん"],
      sleep_talk: [],
      wake_light: [],
      wake_deep: [],
      repeat: ["ええと"],
      long_wait: ["まだかかりそう"],
      timeout: [],
      unreachable: [],
      threads_open: [],
      threads_raise: [],
      ask_allow: [],
      ask_choose: [],
      ask_allow_interject: [],
      ask_choose_interject: [],
      resume: [],
      quit_confirm: [],
      tool: {},
    });
  });

  it("editing the tool textarea parses '_default' and 'tool_id = phrase' lines into the tool tier", () => {
    const fs = makeFillerSettings();
    const spy = vi.spyOn(fs, "setCustomPool");
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const tool = qc.el.querySelector<HTMLTextAreaElement>(".yui-filler .yui-filler-tool-textarea")!;
    tool.value = "checking...\nterminal = running it";
    act(() => tool.dispatchEvent(new Event("input", { bubbles: true })));

    expect(spy).toHaveBeenCalledWith("ja", {
      first: [],
      sleep_talk: [],
      wake_light: [],
      wake_deep: [],
      repeat: [],
      long_wait: [],
      timeout: [],
      unreachable: [],
      threads_open: [],
      threads_raise: [],
      ask_allow: [],
      ask_choose: [],
      ask_allow_interject: [],
      ask_choose_interject: [],
      resume: [],
      quit_confirm: [],
      tool: { _default: ["checking..."], terminal: ["running it"] },
    });
  });

  it("reflectFiller serializes the stored tool tier back into '_default' then 'key = phrase' lines", () => {
    const fs = seededFiller({
      enabled: true,
      language: "ja",
      customPools: {
        ja: {
          long_wait: ["まだかかりそう"],
          timeout: ["諦めちゃった"],
          unreachable: ["つながらない"],
          tool: { web_search: ["searching"], _default: ["checking..."] },
        },
      },
    });
    const qc = buildQc({ fillerSettings: fs });
    act(() => qc.open());

    const longWait = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-long-wait-textarea",
    )!;
    const timeout = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-timeout-textarea",
    )!;
    const unreachable = qc.el.querySelector<HTMLTextAreaElement>(
      ".yui-filler .yui-filler-unreachable-textarea",
    )!;
    const tool = qc.el.querySelector<HTMLTextAreaElement>(".yui-filler .yui-filler-tool-textarea")!;
    expect(longWait.value).toBe("まだかかりそう");
    expect(timeout.value).toBe("諦めちゃった");
    expect(unreachable.value).toBe("つながらない");
    expect(tool.value).toBe("checking...\nweb_search = searching");
  });
});
