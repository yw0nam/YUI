// @vitest-environment jsdom
/**
 * qc-voice-tuning.test.tsx — the Voice page's Voice tuning section through the panel: the active
 * provider's rows and values, the reset, the slider and steps commits, and the provider switch.
 */

import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../../../contract";
import {
  createTtsParamsSettings,
  type TtsParamsSettings,
} from "../../../../../settings/voice/tts-params/tts-params-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function providerOf(value: string): EndpointsConfig["tts_provider"] {
  return value === "irodori" || value === "openai" || value === "fish" ? value : undefined;
}

/** Types into a number field and leaves it, the way the user commits a typed value. */
function typeAndBlur(input: HTMLInputElement, value: string): void {
  act(() => input.focus());
  fireEvent.change(input, { target: { value } });
  act(() => input.blur());
}

describe("createQuickControls — the Voice tuning section", () => {
  let mount: HTMLElement;
  const qcs: ReturnType<typeof createQuickControls>[] = [];

  beforeEach(() => {
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    setLocale("en");
    mount = document.body.appendChild(document.createElement("div"));
  });

  afterEach(() => {
    act(() => {
      for (const qc of qcs.splice(0)) qc.dispose();
    });
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function build(
    provider: "irodori" | "openai" | "fish",
    stored?: TtsParamsSettings,
    ttsBaseUrl = "https://tts.test",
  ) {
    const args = defaultQcArgs(mount);
    args.endpointsSettings.set({ tts_provider: provider, tts_base_url: ttsBaseUrl });
    const ttsParamsSettings = createTtsParamsSettings();
    for (const [name, values] of Object.entries(stored ?? {})) {
      for (const [param, value] of Object.entries(values))
        ttsParamsSettings.setParam(name, param, value);
    }
    const getEndpoints = (): EndpointsConfig => ({
      chat_base_url: "",
      stt_base_url: "",
      tts_base_url: args.endpointsSettings.get().tts_base_url,
      tts_provider: providerOf(args.endpointsSettings.get().tts_provider),
    });
    const qc = createQuickControls({ ...args, ttsParamsSettings, getEndpoints });
    qcs.push(qc);
    qc.open({ page: "voice" });
    const tuning = qc.el.querySelector<HTMLElement>("#yui-panel-voice .yui-tuning");
    return { qc, args, ttsParamsSettings, tuning };
  }

  /** The labels and shown values of the section's rows, in order. */
  function rows(tuning: HTMLElement) {
    const labels = [
      ...tuning.querySelectorAll<HTMLElement>(".yui-gain__label, .yui-row__label"),
    ].map((label) => label.textContent);
    const values = [...tuning.querySelectorAll<HTMLElement>(".yui-gain__value")].map(
      (value) => value.textContent,
    );
    return { labels, values };
  }

  it.each([
    [
      "fish",
      "Fish Audio",
      "Fish Audio's settings. Each provider keeps its own.",
      ["Speed", "Variation", "Top P"],
      ["1.0", "0.7", "0.7"],
      null,
    ],
    [
      "irodori",
      "Irodori",
      "Irodori's settings. Each provider keeps its own.",
      ["Speed", "Steps"],
      ["1.0"],
      "40",
    ],
    [
      "openai",
      "OpenAI-compatible",
      "OpenAI-compatible's settings. Each provider keeps its own.",
      ["Speed"],
      ["1.0"],
      null,
    ],
  ] as const)("%s shows its own rows with the defaults", (provider, providerName, help, labels, values, steps) => {
    const s = build(provider);
    const tuning = s.tuning;
    const voice = s.qc.el.querySelector<HTMLElement>("#yui-panel-voice")!;

    expect(within(voice).getByRole("heading", { name: `${providerName} tuning` })).not.toBeNull();
    const about = within(voice).getByRole("button", { name: `About ${providerName} tuning` });
    act(() => {
      fireEvent.click(about);
    });
    expect(document.body.textContent).toContain(help);
    expect(rows(tuning!)).toEqual({ labels, values });
    if (steps === null) expect(within(tuning!).queryByLabelText("Steps")).toBeNull();
    else expect(within(tuning!).getByLabelText<HTMLInputElement>("Steps").value).toBe(steps);
    expect(within(tuning!).queryByRole("button", { name: "Reset to default" })).toBeNull();
  });

  it("one ArrowRight on the Speed slider stores 1.05 and shows Reset", () => {
    const s = build("fish");
    expect(s.tuning).not.toBeNull();

    act(() => {
      fireEvent.keyDown(within(s.tuning!).getByRole("slider", { name: "Speed" }), {
        key: "ArrowRight",
      });
    });

    expect(s.ttsParamsSettings.get()).toEqual({ fish: { speed: 1.05 } });
    expect(s.tuning!.querySelector(".yui-gain__value")?.textContent).toBe("1.05");
    expect(within(s.tuning!).getByRole("button", { name: "Reset to default" })).not.toBeNull();
  });

  it("Reset clears the active provider's values and leaves the others", () => {
    const s = build("fish", { fish: { speed: 1.2 }, irodori: { num_steps: 20 } });
    expect(s.tuning).not.toBeNull();

    act(() => {
      within(s.tuning!).getByRole("button", { name: "Reset to default" }).click();
    });

    expect(s.ttsParamsSettings.get()).toEqual({ irodori: { num_steps: 20 } });
    expect(s.tuning!.querySelector(".yui-gain__value")?.textContent).toBe("1.0");
    expect(within(s.tuning!).queryByRole("button", { name: "Reset to default" })).toBeNull();
  });

  it("a Steps commit stores a whole number, and 0 or an empty field changes nothing", () => {
    const s = build("irodori");
    expect(s.tuning).not.toBeNull();
    const steps = within(s.tuning!).getByLabelText<HTMLInputElement>("Steps");
    expect(steps.value).toBe("40");

    typeAndBlur(steps, "20");
    expect(s.ttsParamsSettings.get()).toEqual({ irodori: { num_steps: 20 } });

    typeAndBlur(steps, "0");
    expect(s.ttsParamsSettings.get()).toEqual({ irodori: { num_steps: 20 } });
    expect(steps.value).toBe("20");

    typeAndBlur(steps, "");
    expect(s.ttsParamsSettings.get()).toEqual({ irodori: { num_steps: 20 } });
    expect(steps.value).toBe("20");

    typeAndBlur(steps, "20.6");
    expect(s.ttsParamsSettings.get()).toEqual({ irodori: { num_steps: 21 } });
    expect(steps.value).toBe("21");
  });

  it("the endpoint store's provider picks the rows, and each provider reads its own values", () => {
    const s = build("fish", { fish: { speed: 1.2 } });
    expect(s.tuning).not.toBeNull();
    expect(s.tuning!.querySelector(".yui-gain__value")?.textContent).toBe("1.2");

    act(() => s.args.endpointsSettings.set({ tts_provider: "irodori" }));

    expect(rows(s.tuning!)).toEqual({ labels: ["Speed", "Steps"], values: ["1.0"] });
    expect(within(s.tuning!).getByLabelText<HTMLInputElement>("Steps").value).toBe("40");

    act(() => s.args.endpointsSettings.set({ tts_provider: "fish" }));

    expect(rows(s.tuning!)).toEqual({
      labels: ["Speed", "Variation", "Top P"],
      values: ["1.2", "0.7", "0.7"],
    });
    expect(within(s.tuning!).queryByLabelText("Steps")).toBeNull();
  });

  it("a stored value above the range shows the default and hides Reset", () => {
    const s = build("fish", { fish: { speed: 5 } });
    expect(s.tuning).not.toBeNull();

    expect(s.tuning!.querySelector(".yui-gain__value")?.textContent).toBe("1.0");
    expect(within(s.tuning!).queryByRole("button", { name: "Reset to default" })).toBeNull();
  });

  it("no voice server set: the page has no tuning group", () => {
    const s = build("irodori", undefined, "");
    const voice = s.qc.el.querySelector<HTMLElement>("#yui-panel-voice")!;

    expect(within(voice).queryByRole("heading", { name: "Irodori tuning" })).toBeNull();

    act(() => s.args.endpointsSettings.set({ tts_base_url: "https://tts.test" }));

    expect(within(voice).getByRole("heading", { name: "Irodori tuning" })).not.toBeNull();
  });
});
