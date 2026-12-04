// @vitest-environment jsdom
/**
 * speaker-section.test.tsx — the paste-a-voice-id field under providers that accept any voice id
 * (Fish's library voices): hidden otherwise, Enter selects the pasted id even when the list
 * doesn't carry it. Also the store subscription's open and mid-swap guards.
 */

import { createServer } from "node:http";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wireSpeakerSelection } from "../../../../app/settings/wire-avatar";
import type { EndpointsConfig } from "../../../../contract";
import { createTtsProvider } from "../../../../io/voice/tts/tts-synth";
import { createSpeakerSelection } from "../../../../io/voice/voices/speaker-selection";
import { createFillerSettings } from "../../../../settings/voice/filler-settings";
import { createTtsParamsSettings } from "../../../../settings/voice/tts-params/tts-params-settings";
import { setLocale } from "../../../i18n";
import "../../test-helpers";
import { renderPage, voiceServerDeps } from "../../test-helpers";
import { createVoicePage } from "../voice-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noopLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

const pages: { unmount(): void }[] = [];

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
  const speakerSelection = createSpeakerSelection({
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

it("keeps pasted OpenAI voice IDs and the selected voice per server", async () => {
  const requests: { method?: string; url?: string; body: unknown }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req.setEncoding("utf8")) body += chunk;
    requests.push({ method: req.method, url: req.url, body: JSON.parse(body) });
    res.end("speech");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address");

  const cloudUrl = "https://api.openai.com";
  const serverUrl = `http://127.0.0.1:${address.port}`;
  let endpoints: EndpointsConfig = {
    chat_base_url: "",
    stt_base_url: "",
    tts_base_url: cloudUrl,
    tts_provider: "openai",
    tts_model: "qwen3-tts",
  };
  const mountVoice = () => {
    const wired = wireSpeakerSelection({
      getEndpoints: () => endpoints,
      log: noopLog,
      broadcastSettings: () => {},
    });
    const { el } = buildPage(wired.canPasteVoiceId, wired);
    const field = el.querySelector<HTMLDivElement>(".yui-spk-manual")!;
    const input = field.querySelector<HTMLInputElement>("input")!;
    return {
      ...wired,
      field,
      paste: (id: string) => {
        input.value = id;
        pressEnter(input);
      },
      row: (id: string) => el.querySelector(`[data-spk-id="${id}"]`),
      ids: () =>
        Array.from(el.querySelectorAll<HTMLElement>("[data-spk-id]"), (row) => row.dataset.spkId),
    };
  };
  const open = async (voice: ReturnType<typeof mountVoice>, url: string) => {
    endpoints = { ...endpoints, tts_base_url: url };
    await act(async () => void (await voice.refreshVoiceList()));
  };

  localStorage.clear();
  try {
    const voice = mountVoice();
    await open(voice, cloudUrl);
    expect(voice.field.hidden).toBe(true);
    expect(voice.ids()).toHaveLength(13);
    await act(async () => fireEvent.click(voice.row("nova")!));

    await open(voice, serverUrl);
    expect(voice.field.hidden).toBe(false);
    expect(voice.ids()).toEqual([]);
    voice.paste("reference");
    voice.paste("  ono_anna  ");
    expect(voice.ids()).toEqual(["reference", "ono_anna"]);
    expect(voice.row("ono_anna")?.getAttribute("aria-checked")).toBe("true");

    const otherUrl = `${serverUrl}/other`;
    await open(voice, otherUrl);
    expect(voice.ids()).toEqual([]);
    voice.paste("remote:voice/2");
    expect(voice.ids()).toEqual(["remote:voice/2"]);

    await open(voice, cloudUrl);
    expect(voice.field.hidden).toBe(true);
    expect(voice.ids()).toHaveLength(13);
    expect(voice.row("nova")?.getAttribute("aria-checked")).toBe("true");
    voice.speakerSelection.dispose();

    const restarted = mountVoice();
    await open(restarted, otherUrl);
    expect(restarted.ids()).toEqual(["remote:voice/2"]);
    await open(restarted, `${serverUrl}/`);
    expect(restarted.ids()).toEqual(["reference", "ono_anna"]);
    expect(restarted.row("ono_anna")?.getAttribute("aria-checked")).toBe("true");

    let speed = 1.25;
    const synth = createTtsProvider({
      getEndpoints: () => endpoints,
      getActiveSpeaker: restarted.speakerSelection.getActive,
      getTtsParams: () => ({ openai: { speed } }),
      // The current request keeps its settings while the transport is being selected.
      selectFetch: async () => {
        speed = 1.75;
        await open(restarted, otherUrl);
        return fetch;
      },
    });
    await synth.synth("Hello");
    await synth.synth("Again");
    expect(requests).toEqual([
      {
        method: "POST",
        url: "/v1/audio/speech",
        body: {
          input: "Hello",
          response_format: "wav",
          model: "qwen3-tts",
          voice: "ono_anna",
          speed: 1.25,
        },
      },
      {
        method: "POST",
        url: "/other/v1/audio/speech",
        body: {
          input: "Again",
          response_format: "wav",
          model: "qwen3-tts",
          voice: "remote:voice/2",
          speed: 1.75,
        },
      },
    ]);
    restarted.speakerSelection.dispose();
  } finally {
    localStorage.clear();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

const legacyUrl = "http://legacy-tts.test";

it.each([
  { previous: "nova", configured: "coral", expected: "nova" },
  { previous: null, configured: "coral", expected: "coral" },
  { previous: "unlisted-voice", configured: "unknown", expected: "alloy" },
])("keeps $expected for an OpenAI-compatible server already configured at startup", async ({
  previous,
  configured,
  expected,
}) => {
  localStorage.clear();
  if (previous !== null) localStorage.setItem("yui.speaker", previous);
  let url = legacyUrl;
  const start = () =>
    wireSpeakerSelection({
      getEndpoints: () => ({ tts_provider: "openai", tts_base_url: url, tts_speaker: configured }),
      log: noopLog,
      broadcastSettings: () => {},
    });
  const voice = start();
  try {
    await voice.refreshVoiceList();
    expect(voice.speakerSelection.list().map((option) => option.id)).toEqual([expected]);
    expect(voice.speakerSelection.getActiveId()).toBe(expected);

    url = "http://different-tts.test";
    await voice.refreshVoiceList();
    expect(voice.speakerSelection.list()).toEqual([]);
    const restarted = start();
    try {
      await restarted.refreshVoiceList();
      expect(restarted.speakerSelection.list()).toEqual([]);
      url = legacyUrl;
      await restarted.refreshVoiceList();
      expect(restarted.speakerSelection.getActiveId()).toBe(expected);
    } finally {
      restarted.speakerSelection.dispose();
    }
  } finally {
    voice.speakerSelection.dispose();
    localStorage.clear();
  }
});

it("keeps unsynced voice additions from both presets and redraws an open list", async () => {
  const url = "http://shared-tts.test";
  const createWindow = (preset: string) => {
    const original = location.href;
    history.replaceState(null, "", `?preset=${preset}`);
    try {
      return wireSpeakerSelection({
        getEndpoints: () => ({ tts_provider: "openai", tts_base_url: url }),
        log: noopLog,
        broadcastSettings: () => {},
      });
    } finally {
      history.replaceState(null, "", original);
    }
  };
  localStorage.clear();
  const first = createWindow("default");
  const second = createWindow("peer");
  const { el } = buildPage(second.canPasteVoiceId, second);
  try {
    await act(async () => {
      await first.refreshVoiceList();
      await second.refreshVoiceList();
      first.speakerSelection.addManualVoiceId("first");
      second.speakerSelection.addManualVoiceId("second");
    });
    const restarted = createWindow("default");
    await restarted.refreshVoiceList();
    const savedIds = restarted.speakerSelection.list().map((option) => option.id);
    expect.soft(savedIds.sort()).toEqual(["alloy", "first", "second"]);
    expect.soft(restarted.speakerSelection.getActiveId()).toBe("first");
    restarted.speakerSelection.dispose();

    act(() => second.speakerSelection.reloadFromStorage());
    expect(el.querySelector('[data-spk-id="first"] .yui-spk__name')?.textContent).toBe("first");
    expect(el.querySelector('[data-spk-id="second"]')?.getAttribute("aria-checked")).toBe("true");
  } finally {
    first.speakerSelection.dispose();
    second.speakerSelection.dispose();
    localStorage.clear();
  }
});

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

describe("speaker list — ids another provider's voice holds", () => {
  beforeEach(() => setLocale("en"));

  it("refuses pasting an id another provider's voice holds, leaving that voice intact", () => {
    const { el, speakerSelection } = buildPage(() => true);
    const ayase = {
      id: "ayase",
      label: "Ayase",
      ref_url: "asset://x/ayase.wav",
      source: "user" as const,
      provider: "irodori" as const,
    };
    speakerSelection.addUserOption(ayase);
    speakerSelection.setOwner("fish");
    const input = el.querySelector<HTMLInputElement>(".yui-spk-manual input")!;

    input.value = "ayase";
    pressEnter(input);

    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(el.querySelector(".yui-spk-manual__error")!.textContent).toBe(
      "Another provider's voice already uses this id",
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
