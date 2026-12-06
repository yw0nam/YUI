// @vitest-environment jsdom
/**
 * speaker-section.test.tsx — the paste-a-voice-id field under providers that accept any voice id
 * (Fish's library voices): hidden otherwise, Enter selects the pasted id even when the list
 * doesn't carry it. Also the store subscription's open and mid-swap guards.
 */

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSpeakerSelection,
  localStorageSpeakerEndpointStorage,
  localStorageSpeakerStorage,
  localStorageUserSpeakerStorage,
} from "../../../../../io/voice/voices/speaker-selection";
import { createFillerSettings } from "../../../../../settings/voice/filler-settings";
import { createTtsParamsSettings } from "../../../../../settings/voice/tts-params/tts-params-settings";
import { setLocale } from "../../../../../ui/i18n";
import "../../test-helpers";
import { renderPage, voiceServerDeps } from "../../test-helpers";
import { createVoicePage } from "../voice-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noopLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

const pages: ReturnType<typeof renderPage>[] = [];

afterEach(() => {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
});

function buildPage(
  canPasteVoiceId: () => boolean,
  overrides: Partial<Parameters<typeof createVoicePage>[0]> = {},
) {
  const fillerSettings = createFillerSettings();
  const speakerSelection =
    overrides.speakerSelection ??
    createSpeakerSelection({
      defaultValue: "natsume",
      available: [{ id: "natsume", label: "Natsume", ref_url: "" }],
    });
  const page = renderPage(
    createVoicePage({
      server: voiceServerDeps(),
      fillerSettings,
      ttsParamsSettings: createTtsParamsSettings(),
      speakerSelection,
      swapSpeaker: vi.fn(async () => {}),
      refreshSpeaker: vi.fn(async () => {}),
      pickVoiceImport: vi.fn(async () => null),
      commitVoiceImport: vi.fn(async () => {}),
      removeVoice: vi.fn(async () => {}),
      canManageVoices: () => true,
      canReuploadVoices: () => true,
      canPasteVoiceId,
      log: noopLog,
      isOpen: () => true,
      ...overrides,
    }),
  );
  pages.push(page);
  return { el: page.el, speakerSelection, page };
}

const pressEnter = (input: HTMLInputElement) =>
  act(() => {
    fireEvent.keyDown(input, { key: "Enter" });
  });

// Lets an async row action (swap, delete) finish inside act.
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe("speaker list — paste-a-voice-id field", () => {
  it("shows the field only when the provider accepts a pasted id", () => {
    const without = buildPage(() => false);
    expect(without.el.querySelector<HTMLDivElement>(".yui-spk-manual")!.hidden).toBe(true);

    const withField = buildPage(() => true);
    expect(withField.el.querySelector<HTMLDivElement>(".yui-spk-manual")!.hidden).toBe(false);
  });

  it("Enter selects a pasted library id that is absent from the list", () => {
    const { el, speakerSelection } = buildPage(() => true);
    const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;

    input.value = "  lib-voice  ";
    pressEnter(input);

    expect(speakerSelection.list()).toContainEqual({
      id: "lib-voice",
      label: "lib-voice",
      ref_url: "",
      source: "user",
      provider: "irodori",
    });
    expect(speakerSelection.getActiveId()).toBe("lib-voice");
    expect(input.value).toBe("");
  });

  it("takes the voice id from a pasted voice page URL", () => {
    const { el, speakerSelection } = buildPage(() => true);
    const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;

    input.value = "https://fish.audio/m/513e5fc83b424eac998e38bb25ee39d7/";
    pressEnter(input);

    expect(speakerSelection.getActiveId()).toBe("513e5fc83b424eac998e38bb25ee39d7");
    expect(input.getAttribute("aria-invalid")).toBe("false");
  });

  it("refuses a URL that is not a voice page, selecting nothing", () => {
    for (const url of ["https://fish.audio/app/text-to-speech/", "https://fish.audio/"]) {
      const { el, speakerSelection } = buildPage(() => true);
      const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;

      input.value = url;
      pressEnter(input);

      expect(input.getAttribute("aria-invalid"), url).toBe("true");
      expect(speakerSelection.listUser(), url).toEqual([]);
      expect(speakerSelection.getActiveId(), url).toBe("natsume");
    }
  });

  it("ignores an empty field", () => {
    const { el, speakerSelection } = buildPage(() => true);
    const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;

    input.value = "   ";
    pressEnter(input);

    expect(speakerSelection.listUser()).toEqual([]);
  });

  it("refuses an id the store cannot keep", () => {
    const { el, speakerSelection } = buildPage(() => true);
    const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;

    input.value = "a/b";
    pressEnter(input);

    expect(speakerSelection.listUser()).toEqual([]);
    expect(speakerSelection.getActiveId()).toBe("natsume");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(el.querySelector(".yui-spk-manual")!.classList.contains("is-invalid")).toBe(true);

    input.value = "lib-voice";
    pressEnter(input);
    expect(input.getAttribute("aria-invalid")).toBe("false");
    expect(el.querySelector(".yui-spk-manual")!.classList.contains("is-invalid")).toBe(false);
  });

  it("re-committing an id that is already listed selects it without duplicating the option", () => {
    const { el, speakerSelection } = buildPage(() => true);
    const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;

    input.value = "lib-voice";
    pressEnter(input);
    input.value = "lib-voice";
    pressEnter(input);

    expect(speakerSelection.listUser().filter((o) => o.id === "lib-voice")).toHaveLength(1);
    expect(speakerSelection.getActiveId()).toBe("lib-voice");
  });
});

describe("speaker list — pasted ids per endpoint", () => {
  const A = "http://127.0.0.1:12393";
  const B = "http://127.0.0.1:12400";

  const rows = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
  const ids = (el: HTMLElement) => rows(el).map((row) => row.dataset.spkId);
  const checkedId = (el: HTMLElement) =>
    rows(el).find((row) => row.getAttribute("aria-checked") === "true")?.dataset.spkId;

  const makeStore = () =>
    createSpeakerSelection({
      defaultValue: "",
      storage: localStorageSpeakerStorage(),
      userStorage: localStorageUserSpeakerStorage(),
      endpointStorage: localStorageSpeakerEndpointStorage(),
    });

  const paste = (el: HTMLElement, id: string): void => {
    const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;
    input.value = id;
    pressEnter(input);
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it("scopes a pasted voice to its endpoint and restores that endpoint's pick", () => {
    const speakerSelection = makeStore();
    const { el } = buildPage(() => true, {
      speakerSelection,
      swapSpeaker: (option) => {
        speakerSelection.select(option.id);
        return Promise.resolve();
      },
    });

    act(() => speakerSelection.setOwner({ provider: "openai", endpoint: A }));
    paste(el, "reference");
    paste(el, "ono_anna");
    expect(ids(el)).toEqual(["reference", "ono_anna"]);
    expect(checkedId(el)).toBe("ono_anna");
    expect(JSON.parse(localStorage.getItem("yui.speaker.endpoints")!)).toEqual({
      [A]: "ono_anna",
    });

    act(() => speakerSelection.setOwner({ provider: "openai", endpoint: B }));
    expect(ids(el)).toEqual([]);
    paste(el, "b_voice");
    expect(ids(el)).toEqual(["b_voice"]);
    expect(checkedId(el)).toBe("b_voice");
    expect(JSON.parse(localStorage.getItem("yui.speaker.endpoints")!)).toEqual({
      [A]: "ono_anna",
      [B]: "b_voice",
    });

    act(() => speakerSelection.setOwner({ provider: "openai", endpoint: A }));
    expect(ids(el)).toEqual(["reference", "ono_anna"]);
    expect(checkedId(el)).toBe("ono_anna");
    expect(
      el
        .querySelector<HTMLElement>('.yui-spk[data-spk-id="reference"]')!
        .getAttribute("aria-checked"),
    ).toBe("false");

    act(() => speakerSelection.setOwner({ provider: "openai" }));
    expect(ids(el)).toEqual([]);

    const restarted = makeStore();
    act(() => restarted.setOwner({ provider: "openai", endpoint: A }));
    const { el: restartedEl } = buildPage(() => true, { speakerSelection: restarted });
    expect(ids(restartedEl)).toEqual(["reference", "ono_anna"]);
    expect(checkedId(restartedEl)).toBe("ono_anna");
  });

  it("keeps delete on a pasted id under a provider with no voice management", async () => {
    const removeVoice = vi.fn(async () => {});
    const speakerSelection = createSpeakerSelection({
      defaultValue: "natsume",
      available: [{ id: "natsume", label: "Natsume", ref_url: "" }],
    });
    speakerSelection.addUserOption({
      id: "pasted",
      label: "pasted",
      ref_url: "",
      source: "user",
    });
    speakerSelection.addUserOption({
      id: "clip",
      label: "clip",
      ref_url: "asset://x/clip.wav",
      source: "user",
    });
    const { el } = buildPage(() => false, {
      speakerSelection,
      canManageVoices: () => false,
      removeVoice,
    });

    const row = () => el.querySelector<HTMLElement>('.yui-spk[data-spk-id="pasted"]');
    expect(row()!.querySelector(".yui-spk__remove")).not.toBeNull();
    expect(
      el
        .querySelector<HTMLElement>('.yui-spk[data-spk-id="clip"]')!
        .querySelector(".yui-spk__remove"),
    ).toBeNull();

    act(() => row()!.querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    act(() => row()!.querySelector<HTMLButtonElement>(".yui-spk__remove")!.click());
    await flush();

    expect(removeVoice).toHaveBeenCalledWith("pasted");
    expect(row()).toBeNull();
  });
});

describe("speaker list — ids another provider's voice holds", () => {
  beforeEach(() => setLocale("en"));

  it.each([
    ["another provider's", { provider: "irodori" }, { provider: "fish" }],
    [
      "another server's",
      { provider: "openai", endpoint: "http://a" },
      { provider: "openai", endpoint: "http://b" },
    ],
  ] as const)("refuses pasting an id %s voice holds, leaving that voice intact", (_label, heldOwner, owner) => {
    const { el, speakerSelection } = buildPage(() => true);
    const ayase = {
      id: "ayase",
      label: "Ayase",
      ref_url: "asset://x/ayase.wav",
      source: "user" as const,
      ...heldOwner,
    };
    speakerSelection.addUserOption(ayase);
    speakerSelection.setOwner(owner);
    const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;

    input.value = "ayase";
    pressEnter(input);

    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(el.querySelector(".yui-spk-manual__error")!.textContent).toBe(
      "A voice of another provider or server already uses this id",
    );
    expect(speakerSelection.listUser()).toEqual([ayase]);
    expect(speakerSelection.getActiveId()).not.toBe("ayase");
  });

  it("an import naming row refuses a name whose id another provider's voice holds", async () => {
    const commitVoiceImport = vi.fn(async () => {});
    const { el, speakerSelection } = buildPage(() => false, {
      pickVoiceImport: vi.fn(async () => ({
        stagedId: "import-ayase",
        seedName: "ayase",
        discard: vi.fn(async () => {}),
      })),
      commitVoiceImport,
    });
    act(() => {
      speakerSelection.addUserOption({
        id: "ayase",
        ref_url: "",
        source: "user",
        provider: "fish",
      });
    });

    act(() => el.querySelector<HTMLButtonElement>(".yui-spk--add")!.click());
    await vi.waitFor(() => expect(el.querySelector(".yui-spk .yui-ep-input")).not.toBeNull());
    const input = el.querySelector<HTMLInputElement>(".yui-spk .yui-ep-input")!;

    expect(el.textContent).toContain("another provider's voice uses this name");
    pressEnter(input);
    expect(commitVoiceImport).not.toHaveBeenCalled();
    expect(el.querySelector(".yui-spk .yui-ep-input")).not.toBeNull();
  });
});

describe("speaker list — store subscription", () => {
  function build({
    open = true,
    swapSpeaker = vi.fn(async () => {}),
  }: {
    open?: boolean;
    swapSpeaker?: () => Promise<void>;
  } = {}) {
    const speakerSelection = createSpeakerSelection({
      defaultValue: "natsume",
      available: [
        { id: "natsume", label: "Natsume", ref_url: "" },
        { id: "ayase", label: "Ayase", ref_url: "" },
      ],
    });
    const { el } = buildPage(() => false, { speakerSelection, swapSpeaker, isOpen: () => open });
    const rows = () => Array.from(el.querySelectorAll<HTMLElement>(".yui-spk[role=radio]"));
    const checked = () =>
      rows().find((r) => r.getAttribute("aria-checked") === "true")!.dataset.spkId;
    return { speakerSelection, rows, checked };
  }

  it("a store change re-renders the rows while open, not while closed and not mid-swap", () => {
    const closed = build({ open: false });
    act(() => closed.speakerSelection.select("ayase"));
    expect(closed.checked()).toBe("natsume");

    const opened = build();
    act(() => opened.speakerSelection.select("ayase"));
    expect(opened.checked()).toBe("ayase");

    const swapping = build({ swapSpeaker: () => new Promise<void>(() => {}) });
    act(() => swapping.rows()[1].click());
    act(() => swapping.speakerSelection.select("ayase"));
    expect(swapping.checked()).toBe("natsume");
  });
});
