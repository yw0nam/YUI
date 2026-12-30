// @vitest-environment jsdom
/**
 * filler-row.test.tsx — the thinking-filler section of the Voice page: grouped kind rows,
 * emotion picks and Reset, Try/Stop with polite status notes and cleanup, language segment,
 * and phrase textareas.
 */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FillerConfig } from "../../../../../config/validators/filler";
import type {
  FillerPreview,
  FillerPreviewEnded,
  FillerPreviewReceived,
  FillerPreviewStop,
} from "../../../../../io/bridge/settings-bridge";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { createRestSettings } from "../../../../../settings/rest/rest-settings";
import {
  createFillerSettings,
  type FillerSettings,
} from "../../../../../settings/voice/filler-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls, type QuickControlsOptions } from "../../quick-controls";
import { defaultQcArgs, makeVoiceOutput, pickOption } from "../../test-helpers";
import type { FillerTryPort } from "./filler-try";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pages: ReturnType<typeof createQuickControls>[] = [];

type FillerSettingsStore = ReturnType<typeof createFillerSettings>;

const TEXTAREAS = [
  "first",
  "sleep-talk",
  "wake-light",
  "wake-deep",
  "repeat",
  "long-wait",
  "timeout",
  "unreachable",
  "threads-open",
  "threads-raise",
  "ask-allow",
  "ask-choose",
  "ask-allow-interject",
  "ask-choose-interject",
  "resume",
  "quit-confirm",
  "tool",
] as const;

function seededFiller(over: Partial<FillerSettings> = {}): FillerSettingsStore {
  let stored: FillerSettings = {
    enabled: true,
    language: "ja",
    customPools: {},
    customEmotions: {},
    ...over,
  };
  return createFillerSettings({
    storage: {
      load: () => stored,
      save: (s) => {
        stored = s;
      },
    },
  });
}

const SHIPPED_CONFIG: FillerConfig = {
  gap_ms: 7000,
  gap_jitter_ms: 1500,
  max_repeats: 3,
  gap_growth: 2,
  long_wait_ms: 40000,
  emotions: {
    first: "thinking",
    sleep_talk: "sleepy",
    wake_light: "surprised",
    wake_deep: "sleepy",
    repeat: "thinking",
    long_wait: "embarrassed",
    tool: "curious",
    timeout: "sad",
    unreachable: "sad",
    threads_open: "happy",
    threads_raise: "happy",
    ask_allow: "curious",
    ask_choose: "curious",
    ask_allow_interject: "surprised",
    ask_choose_interject: "surprised",
    resume: "happy",
    quit_confirm: "sad",
  },
  pools: {
    en: {
      first: ["Let me think..."],
      sleep_talk: ["Mmh..."],
      wake_light: ["Ah... I wasn't asleep...!"],
      wake_deep: ["Mmm... I'm up."],
      repeat: ["Well..."],
      long_wait: ["This is taking a bit. Hang tight."],
      tool: { _default: ["Let me check on that..."], terminal: ["Running that."] },
      timeout: ["Sorry, I gave up waiting."],
      unreachable: ["I can't connect right now."],
      threads_open: ["Let me open Threads."],
      threads_raise: ["Bringing Threads forward."],
      ask_allow: ["Can you allow this one?"],
      ask_choose: ["Which one do you want?"],
      ask_allow_interject: ["Hold on, allow this first?"],
      ask_choose_interject: ["Oh, hang on, pick one?"],
      resume: ["Now where was I..."],
      quit_confirm: ["You're leaving already?"],
    },
    ja: {
      first: ["うーん…"],
      sleep_talk: ["むにゃ…"],
      wake_light: ["あ…寝てないよ…!"],
      wake_deep: ["んん…起きた。"],
      repeat: ["ええと…"],
      long_wait: ["ちょっと時間かかってるね…"],
      tool: { _default: ["ちょっと調べてみるね…"], terminal: ["ターミナル動かすね。"] },
      timeout: ["ごめん、諦めちゃった。"],
      unreachable: ["今つながらないみたい。"],
      threads_open: ["スレッド開くね。"],
      threads_raise: ["手前に出すね。"],
      ask_allow: ["これ、許可してくれる?"],
      ask_choose: ["どれにする?"],
      ask_allow_interject: ["あ、これ許可してくれる?"],
      ask_choose_interject: ["あ、どれにする?"],
      resume: ["えっと、続きなんだけど。"],
      quit_confirm: ["もう行っちゃうの?"],
    },
    ko: {
      first: ["음…"],
      sleep_talk: ["흠냐…"],
      wake_light: ["아… 안 잤어…!"],
      wake_deep: ["으응… 깼어."],
      repeat: ["글쎄…"],
      long_wait: ["좀 오래 걸리네…"],
      tool: { _default: ["잠깐 찾아볼게…"], terminal: ["터미널 돌려볼게."] },
      timeout: ["미안, 포기했어."],
      unreachable: ["지금 연결이 안 돼."],
      threads_open: ["스레드 창 열어 볼게."],
      threads_raise: ["앞으로 가져올게."],
      ask_allow: ["이거 허락해 줄래?"],
      ask_choose: ["골라 줄래?"],
      ask_allow_interject: ["잠깐, 이거부터 허락해 줄래?"],
      ask_choose_interject: ["잠깐, 이거 골라 줄래?"],
      resume: ["하던 말 마저 할게."],
      quit_confirm: ["벌써 가려고?"],
    },
  },
};

function fakeTryPort() {
  const sent: FillerPreview[] = [];
  const stops: FillerPreviewStop[] = [];
  const receivedListeners = new Set<(received: FillerPreviewReceived) => void>();
  const listeners = new Set<(ended: FillerPreviewEnded) => void>();
  const port: FillerTryPort = {
    send: (req) => {
      sent.push(req);
    },
    stop: (s) => {
      stops.push(s);
    },
    onReceived: (cb) => {
      receivedListeners.add(cb);
      return () => {
        receivedListeners.delete(cb);
      };
    },
    onEnded: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
  return {
    port,
    sent,
    stops,
    emitReceived(received: FillerPreviewReceived): void {
      act(() => {
        for (const cb of [...receivedListeners]) cb(received);
      });
    },
    emitEnded(ended: FillerPreviewEnded): void {
      act(() => {
        for (const cb of [...listeners]) cb(ended);
      });
    },
  };
}

/** The Voice tab as the panel renders it, with the filler store injected. */
function buildRoot(fillerSettings: FillerSettingsStore, extra: Partial<QuickControlsOptions> = {}) {
  const mount = document.body.appendChild(document.createElement("div"));
  const qc = createQuickControls({
    ...defaultQcArgs(mount),
    fillerSettings,
    getFillerConfig: () => SHIPPED_CONFIG,
    ...extra,
  });
  act(() => qc.open({ page: "voice" }));
  pages.push(qc);
  return {
    el: qc.el,
    qc,
    refresh: () => {
      act(() => qc.open({ page: "voice" }));
    },
  };
}

function langButtons(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>(".yui-filler-lang-seg .yui-seg__btn"));
}

function textarea(root: HTMLElement, name: (typeof TEXTAREAS)[number]): HTMLTextAreaElement {
  return root.querySelector<HTMLTextAreaElement>(`.yui-filler-${name}-textarea`)!;
}

function values(root: HTMLElement): string[] {
  return TEXTAREAS.map((name) => textarea(root, name).value);
}

const EN_POOL = {
  first: ["Hmm..."],
  sleep_talk: ["Mmh..."],
  wake_light: ["Ah...!"],
  wake_deep: ["Mmm..."],
  repeat: ["Still thinking..."],
  long_wait: ["This is taking a while"],
  timeout: ["I gave up"],
  unreachable: ["No connection"],
  threads_open: ["Opening Threads"],
  threads_raise: ["Bringing it up"],
  ask_allow: ["Can you allow this?"],
  ask_choose: ["Which one?"],
  ask_allow_interject: ["Oh, allow this first?"],
  ask_choose_interject: ["Oh, which one?"],
  resume: ["Now, where was I..."],
  quit_confirm: ["You're leaving already?"],
  tool: { web_search: ["searching"], _default: ["checking..."] },
};
const EN_VALUES = [
  "Hmm...",
  "Mmh...",
  "Ah...!",
  "Mmm...",
  "Still thinking...",
  "This is taking a while",
  "I gave up",
  "No connection",
  "Opening Threads",
  "Bringing it up",
  "Can you allow this?",
  "Which one?",
  "Oh, allow this first?",
  "Oh, which one?",
  "Now, where was I...",
  "You're leaving already?",
  "checking...\nweb_search = searching",
];

describe("the thinking-filler section", () => {
  beforeEach(() => {
    try {
      globalThis.localStorage?.clear();
    } catch {
      /* Ignore environments without localStorage */
    }
    setLocale("ko");
  });

  afterEach(() => {
    act(() => {
      for (const qc of pages.splice(0)) qc.dispose();
    });
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("a click on a language button persists it, moves aria-checked/tabindex and writes the eight textareas", () => {
    const fs = seededFiller({ customPools: { ja: { first: ["うーん"] }, en: EN_POOL } });
    const { el: root } = buildRoot(fs);
    const btns = langButtons(root);
    expect(btns.map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);

    act(() => btns[1].click());

    expect(fs.get().language).toBe("en");
    expect(btns.map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(btns.map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    expect(values(root)).toEqual(EN_VALUES);
  });

  it("an arrow key on the language segment does the same and moves focus", async () => {
    const fs = seededFiller({ customPools: { en: EN_POOL } });
    const { el: root } = buildRoot(fs);
    const btns = langButtons(root);

    await act(async () => {
      fireEvent.keyDown(btns[0], { key: "ArrowRight" });
    });

    expect(fs.get().language).toBe("en");
    expect(btns.map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(btns.map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    expect(values(root)).toEqual(EN_VALUES);
    expect(document.activeElement).toBe(btns[1]);
  });

  it("textarea input persists the parsed pool for the current language, tool lines included", () => {
    const fs = seededFiller({ language: "ko" });
    const page = buildRoot(fs);
    const root = page.el;

    textarea(root, "first").value = "음…\n\n  글쎄…  \n";
    textarea(root, "tool").value = "checking...\nterminal = running it";
    act(() => {
      fireEvent.input(textarea(root, "first"));
      fireEvent.input(textarea(root, "tool"));
    });

    expect(fs.get().customPools).toEqual({
      ko: {
        first: ["음…", "글쎄…"],
        tool: { _default: ["checking..."], terminal: ["running it"] },
      },
    });
    // The stored tool tier serializes back to the text that produced it when the panel opens again.
    textarea(root, "tool").value = "";
    const reopened = buildRoot(fs);
    expect(textarea(reopened.el, "tool").value).toBe("checking...\nterminal = running it");
  });

  it("shows the Quit line and saves edited lines under quit_confirm", () => {
    setLocale("en");
    const fs = seededFiller({ language: "en" });
    const { el: root } = buildRoot(fs);

    expect(root.textContent).toContain("Confirming Quit");
    const quit = root.querySelector<HTMLTextAreaElement>(".yui-filler-quit-confirm-textarea")!;
    quit.value = "You're leaving already?\nWait!";
    act(() => fireEvent.input(quit));

    expect(fs.get().customPools.en?.quit_confirm).toEqual(["You're leaving already?", "Wait!"]);
  });

  it.each([
    { tier: "sleep_talk", cls: "sleep-talk", label: "Talking in her sleep" },
    { tier: "wake_light", cls: "wake-light", label: "Waking from a nap" },
    { tier: "wake_deep", cls: "wake-deep", label: "Waking from a deep sleep" },
  ] as const)("shows the $tier line and saves edited lines under it", ({ tier, cls, label }) => {
    setLocale("en");
    const fs = seededFiller({ language: "en" });
    const { el: root } = buildRoot(fs);

    expect(root.textContent).toContain(label);
    const field = root.querySelector<HTMLTextAreaElement>(`.yui-filler-${cls}-textarea`);
    expect(field).not.toBeNull();
    field!.value = "Ah...!\nWait, I'm awake.";
    act(() => fireEvent.input(field!));

    expect(fs.get().customPools.en?.[tier]).toEqual(["Ah...!", "Wait, I'm awake."]);
  });

  it("keeps what the user is typing in a pool textarea", () => {
    const fs = seededFiller({ customPools: { ja: { first: ["a", "b", "c"] } } });
    const { el: root } = buildRoot(fs);
    const first = textarea(root, "first");
    expect(first.value).toBe("a\nb\nc");

    first.focus();
    first.value = "a\n\nc";
    act(() => fireEvent.input(first));

    expect(first.value).toBe("a\n\nc");
  });

  it("writes the new language's pool into a focused textarea, and typing saves there only", () => {
    const fs = seededFiller({ customPools: { ja: { first: ["うーん"] }, en: EN_POOL } });
    const { el: root } = buildRoot(fs);
    const first = textarea(root, "first");
    first.focus();

    act(() => fs.setLanguage("en"));
    expect(first.value).toBe("Hmm...");

    first.value = "Hmm?\nOkay";
    act(() => fireEvent.input(first));

    expect(fs.get().customPools.en?.first).toEqual(["Hmm?", "Okay"]);
    expect(fs.get().customPools.ja).toEqual({ first: ["うーん"] });
  });

  it("typing in one field keeps a phrase of another kind that another store on the same storage just wrote", () => {
    let stored: FillerSettings = {
      enabled: true,
      language: "ja",
      customPools: {},
      customEmotions: {},
    };
    const storage = {
      load: () => stored,
      save: (s: FillerSettings) => {
        stored = s;
      },
    };
    const fs = createFillerSettings({ storage });
    const other = createFillerSettings({ storage });
    const { el: root } = buildRoot(fs);
    act(() => other.setCustomPool("ja", { repeat: ["あれ…"] }));

    const first = textarea(root, "first");
    first.value = "うーん";
    act(() => fireEvent.input(first));

    expect(stored.customPools.ja).toEqual({ first: ["うーん"], repeat: ["あれ…"] });
  });

  it("an open writes the store's values into the textareas", () => {
    const fs = seededFiller({ customPools: { ja: { first: ["うーん"] } } });
    const page = buildRoot(fs);
    textarea(page.el, "first").value = "unsaved edit";

    const reopened = buildRoot(fs);

    expect(textarea(reopened.el, "first").value).toBe("うーん");
  });

  it("a store change redraws the segment and textareas", () => {
    const fs = seededFiller({ customPools: { en: EN_POOL } });
    const { el: root } = buildRoot(fs);

    act(() => fs.setLanguage("en"));

    expect(langButtons(root).map((b) => b.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    expect(langButtons(root).map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    expect(values(root)).toEqual(EN_VALUES);
  });

  it("picking an emotion stores it, picking the shipped value clears it, and Reset clears all while keeping phrases and focusing the first Select", async () => {
    setLocale("en");
    const fs = seededFiller({
      language: "en",
      customPools: { en: { long_wait: ["Still working on it..."] } },
    });
    const { el: root } = buildRoot(fs);
    const filler = root.querySelector<HTMLElement>(".yui-filler")!;

    expect(
      within(filler)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["While you wait", "In the armchair", "Asking you", "Threads and Quit"]);
    expect(within(filler).getByRole("region", { name: "While you wait" })).not.toBeNull();

    const longWaitSelect = within(filler).getByRole("combobox", {
      name: "Emotion for Taking a while",
    });
    const firstSelect = within(filler).getByRole("combobox", {
      name: "Emotion for When waiting starts",
    });
    expect(longWaitSelect.textContent).toBe("Embarrassed");
    expect(within(filler).queryByRole("button", { name: "Reset emotions" })).toBeNull();

    await pickOption(longWaitSelect, "Sad");

    expect(fs.get().customEmotions).toEqual({ long_wait: "sad" });
    expect(longWaitSelect.textContent).toBe("Sad");
    expect(within(filler).getByRole("button", { name: "Reset emotions" })).not.toBeNull();

    await pickOption(longWaitSelect, "Embarrassed");

    expect(fs.get().customEmotions).toEqual({});
    expect(within(filler).queryByRole("button", { name: "Reset emotions" })).toBeNull();

    // Pick No emotion and Neutral (verify both store properly), then Reset clears all and focuses the first Select.
    await pickOption(longWaitSelect, "No emotionNo voice direction or face");
    await pickOption(firstSelect, "NeutralEven tone, neutral face");
    expect(fs.get().customEmotions).toEqual({ long_wait: "none", first: "neutral" });
    expect(longWaitSelect.textContent).toBe("No emotion");
    expect(firstSelect.textContent).toBe("Neutral");

    const resetBtn = within(filler).getByRole("button", { name: "Reset emotions" });
    resetBtn.focus();
    expect(document.activeElement).toBe(resetBtn);
    act(() => {
      resetBtn.click();
    });

    expect(fs.get().customEmotions).toEqual({});
    expect(fs.get().customPools.en?.long_wait).toEqual(["Still working on it..."]);
    expect(within(filler).queryByRole("button", { name: "Reset emotions" })).toBeNull();
    expect(document.activeElement).toBe(firstSelect);
  });

  it("a language switch keeps every kind's emotion while updating the shown phrases", async () => {
    setLocale("en");
    const fs = seededFiller({
      language: "en",
      customEmotions: { long_wait: "sad" },
    });
    const { el: root } = buildRoot(fs);
    const filler = root.querySelector<HTMLElement>(".yui-filler")!;

    expect(
      filler.querySelector('[data-kind-row="long_wait"] .yui-filler-kind__preview')?.textContent,
    ).toBe("This is taking a bit. Hang tight.");
    expect(
      filler.querySelector('[data-kind-row="tool"] .yui-filler-kind__preview')?.textContent,
    ).toBe("Let me check on that...");

    act(() => langButtons(root)[2].click());

    expect(fs.get().language).toBe("ko");
    expect(fs.get().customEmotions).toEqual({ long_wait: "sad" });
    expect(
      within(filler).getByRole("combobox", { name: "Emotion for Taking a while" }).textContent,
    ).toBe("Sad");
    expect(
      filler.querySelector('[data-kind-row="long_wait"] .yui-filler-kind__preview')?.textContent,
    ).toBe("좀 오래 걸리네…");
  });

  it("Try sends the shown phrase and emotion, reads Stop, Stop frees at once, and an old id answer changes nothing", () => {
    setLocale("en");
    const fs = seededFiller({
      enabled: false,
      language: "en",
      customPools: {
        en: {
          long_wait: ["Still working on it..."],
          first: [],
          tool: { _default: ["Checking the tool..."], terminal: ["Running terminal."] },
        },
      },
      customEmotions: { first: "none" },
    });
    const preview = fakeTryPort();
    const voiceOutput = makeVoiceOutput();
    const { el: root } = buildRoot(fs, { fillerTry: preview.port, voiceOutput });
    const filler = root.querySelector<HTMLElement>(".yui-filler")!;

    // Custom phrase + shipped emotion, even with fillers switched off.
    const tryLongWait = within(filler).getByRole("button", { name: "Try Taking a while" });
    expect(tryLongWait.getAttribute("aria-pressed")).toBeNull();
    expect(tryLongWait.getAttribute("title")).toBeNull();
    act(() => tryLongWait.click());

    expect(preview.sent).toEqual([
      {
        id: expect.any(String),
        text: "Still working on it...",
        emotion: "embarrassed",
        voiceOn: true,
      },
    ]);
    const firstId = preview.sent[0].id;
    const stopLongWait = within(filler).getByRole("button", { name: "Stop Taking a while" });
    expect(stopLongWait.getAttribute("aria-pressed")).toBeNull();
    expect(stopLongWait.classList.contains("is-playing")).toBe(true);
    expect(stopLongWait.textContent).toBe("Stop");

    // Try another kind (emptied phrases fall back to shipped; No emotion sends null).
    const tryFirst = within(filler).getByRole("button", { name: "Try When waiting starts" });
    act(() => tryFirst.click());

    expect(preview.sent).toHaveLength(2);
    const secondId = preview.sent[1].id;
    expect(secondId).not.toBe(firstId);
    expect(preview.sent[1]).toEqual({
      id: secondId,
      text: "Let me think...",
      emotion: null,
      voiceOn: true,
    });
    expect(
      within(filler)
        .getByRole("button", { name: "Try Taking a while" })
        .classList.contains("is-playing"),
    ).toBe(false);
    expect(
      within(filler)
        .getByRole("button", { name: "Stop When waiting starts" })
        .classList.contains("is-playing"),
    ).toBe(true);

    // Answer for the old id changes nothing.
    preview.emitEnded({ id: firstId, result: "failed" });
    expect(
      within(filler)
        .getByRole("button", { name: "Stop When waiting starts" })
        .classList.contains("is-playing"),
    ).toBe(true);
    expect(filler.querySelector('[data-kind-row="long_wait"] [role="status"]')?.textContent).toBe(
      "",
    );

    // Pressing Stop frees the button at once and sends Stop; late answer is dropped.
    act(() => within(filler).getByRole("button", { name: "Stop When waiting starts" }).click());
    expect(preview.stops).toEqual([{ id: secondId }]);
    expect(
      within(filler)
        .getByRole("button", { name: "Try When waiting starts" })
        .classList.contains("is-playing"),
    ).toBe(false);
    preview.emitEnded({ id: secondId, result: "failed" });
    expect(filler.querySelector('[data-kind-row="first"] [role="status"]')?.textContent).toBe("");

    // Tool sends its first _default line.
    act(() => within(filler).getByRole("button", { name: "Try Using a tool" }).click());
    expect(preview.sent[2]).toEqual({
      id: expect.any(String),
      text: "Checking the tool...",
      emotion: "curious",
      voiceOn: true,
    });
  });

  it.each<{
    name: string;
    voiceEnabled: boolean;
    focusHold?: boolean;
    ended: Omit<FillerPreviewEnded, "id">;
    wantText: string;
    wantError?: boolean;
    wantAction?: string;
    checkAction?: (ctx: {
      voiceOutput: ReturnType<typeof makeVoiceOutput>;
      sent: FillerPreview[];
    }) => void;
  }>([
    {
      name: "voice switch off shows Turn on voice, which turns voice on and tries again",
      voiceEnabled: false,
      ended: { result: "off" },
      wantText: "Voice is off. Showing her face and words with no sound.",
      wantAction: "Turn on voice",
      checkAction: ({ voiceOutput, sent }) => {
        expect(voiceOutput.get().enabled).toBe(true);
        expect(sent).toHaveLength(2);
        expect(sent[1].voiceOn).toBe(true);
        expect(sent[1].id).not.toBe(sent[0].id);
      },
    },
    {
      name: "Focus holding voice off shows Turn on voice, which ends the hold and tries again",
      voiceEnabled: true,
      focusHold: true,
      ended: { result: "off" },
      wantText: "Voice is off. Showing her face and words with no sound.",
      wantAction: "Turn on voice",
      checkAction: ({ voiceOutput, sent }) => {
        expect(voiceOutput.get().enabled).toBe(true);
        expect(voiceOutput.isHeldByFocus()).toBe(false);
        expect(sent).toHaveLength(2);
        expect(sent[1].voiceOn).toBe(true);
      },
    },
    {
      name: "off with switch on says no voice is set up yet",
      voiceEnabled: true,
      ended: { result: "off" },
      wantText: "No voice is set up yet.",
    },
    {
      name: "unreachable shows error with Reconnect, which sends a reconnect request",
      voiceEnabled: true,
      ended: { result: "unreachable" },
      wantText: "Voice server not connected",
      wantError: true,
      wantAction: "Reconnect",
      checkAction: ({ sent }) => {
        expect(sent).toHaveLength(2);
        expect(sent[1].reconnect).toBe(true);
        expect(sent[1].id).not.toBe(sent[0].id);
      },
    },
    {
      name: "failed shows server error without an action",
      voiceEnabled: true,
      ended: { result: "failed" },
      wantText: "The voice server could not say this line.",
      wantError: true,
    },
    {
      name: "spoken with plain shows no-tone note when an emotion is set",
      voiceEnabled: true,
      ended: { result: "spoken", noVoiceDirection: true },
      wantText: "This voice server has no tone for this emotion. Her face still shows it.",
    },
    {
      name: "busy says she is in a conversation",
      voiceEnabled: true,
      ended: { result: "busy" },
      wantText: "She is in a conversation. Try again after.",
    },
    {
      name: "away says she is away right now",
      voiceEnabled: true,
      ended: { result: "away" },
      wantText: "She is away right now.",
    },
  ])("Try note: $name", ({
    voiceEnabled,
    focusHold,
    ended,
    wantText,
    wantError,
    wantAction,
    checkAction,
  }) => {
    setLocale("en");
    const fs = seededFiller({ language: "en" });
    const ttsSettings = createFlagSettings(voiceEnabled);
    const restSettings = createRestSettings();
    if (focusHold) {
      restSettings.start("focus_25");
      restSettings.setVoiceOff(true);
    }
    const voiceOutput = makeVoiceOutput(ttsSettings, restSettings);
    const preview = fakeTryPort();
    const { el: root } = buildRoot(fs, { fillerTry: preview.port, voiceOutput });
    const row = root.querySelector<HTMLElement>('[data-kind-row="long_wait"]')!;

    act(() => within(row).getByRole("button", { name: "Try Taking a while" }).click());
    expect(preview.sent).toHaveLength(1);
    preview.emitEnded({ id: preview.sent[0].id, ...ended });

    const live = within(row).getByRole("status");
    expect(live.textContent).toContain(wantText);
    const p = live.querySelector<HTMLElement>(".yui-filler-kind__status")!;
    expect(p.classList.contains("is-error")).toBe(Boolean(wantError));
    if (wantAction) {
      const btn = within(live).getByRole("button", { name: wantAction });
      btn.focus();
      expect(document.activeElement).toBe(btn);
      act(() => btn.click());
      expect(live.textContent).toBe("");
      expect(document.activeElement).toBe(
        within(row).getByRole("button", { name: "Stop Taking a while" }),
      );
      checkAction?.({ voiceOutput, sent: preview.sent });
    } else {
      expect(within(live).queryByRole("button")).toBeNull();
    }
  });

  it("leaving the Voice page, closing the fold, and dispose each send Stop", () => {
    setLocale("en");
    const fs = seededFiller({ language: "en" });
    const preview = fakeTryPort();
    const { el: root, qc } = buildRoot(fs, { fillerTry: preview.port });
    const filler = root.querySelector<HTMLElement>(".yui-filler")!;
    const details = filler.querySelector<HTMLDetailsElement>("details")!;
    act(() => {
      details.open = true;
    });

    // 1. Leaving the Voice page sends Stop.
    act(() => within(filler).getByRole("button", { name: "Try Taking a while" }).click());
    expect(preview.sent).toHaveLength(1);
    const id1 = preview.sent[0].id;
    act(() => {
      root.querySelector<HTMLButtonElement>("#yui-tab-general")!.click();
    });
    expect(preview.stops).toEqual([{ id: id1 }]);

    // Return to Voice tab, start Try again.
    act(() => {
      root.querySelector<HTMLButtonElement>("#yui-tab-voice")!.click();
    });
    act(() => within(filler).getByRole("button", { name: "Try Taking a while" }).click());
    const id2 = preview.sent[1].id;

    // 2. Closing the filler disclosure fold sends Stop.
    act(() => {
      details.open = false;
      fireEvent(details, new Event("toggle"));
    });
    expect(preview.stops).toEqual([{ id: id1 }, { id: id2 }]);

    // 3. Disposing the panel (e.g. display language remount) sends Stop.
    act(() => {
      details.open = true;
    });
    act(() => within(filler).getByRole("button", { name: "Try Taking a while" }).click());
    const id3 = preview.sent[2].id;
    act(() => qc.dispose());
    pages.pop();
    expect(preview.stops).toEqual([{ id: id1 }, { id: id2 }, { id: id3 }]);
  });

  it("a remounted controller on the same port ignores a late answer for the previous controller's Try", () => {
    setLocale("en");
    const fs = seededFiller({ language: "en" });
    const preview = fakeTryPort();
    const first = buildRoot(fs, { fillerTry: preview.port });

    act(() => within(first.el).getByRole("button", { name: "Try Taking a while" }).click());
    expect(preview.sent).toHaveLength(1);
    const firstId = preview.sent[0].id;

    // Simulates a display-language remount: first panel disposes, second mounts on the same port.
    act(() => first.qc.dispose());
    pages.pop();
    const second = buildRoot(fs, { fillerTry: preview.port });
    const row = second.el.querySelector<HTMLElement>('[data-kind-row="long_wait"]')!;

    act(() => within(row).getByRole("button", { name: "Try Taking a while" }).click());
    expect(preview.sent).toHaveLength(2);
    expect(preview.sent[1].id).not.toBe(firstId);

    preview.emitEnded({ id: firstId, result: "failed" });

    expect(
      within(row)
        .getByRole("button", { name: "Stop Taking a while" })
        .classList.contains("is-playing"),
    ).toBe(true);
    expect(within(row).getByRole("status").textContent).toBe("");
  });

  it("after a silent or failed answer, leaving the tab, closing the fold, and closing the window each send Stop once", () => {
    setLocale("en");
    const fs = seededFiller({ language: "en" });
    const preview = fakeTryPort();
    const onCloseWindow = vi.fn();
    const { el: root } = buildRoot(fs, { fillerTry: preview.port, onCloseWindow });
    const filler = root.querySelector<HTMLElement>(".yui-filler")!;
    const details = filler.querySelector<HTMLDetailsElement>("details")!;
    act(() => {
      details.open = true;
    });

    // 1. After a silent ("off") answer, leaving the Voice tab sends Stop once.
    act(() => within(filler).getByRole("button", { name: "Try Taking a while" }).click());
    const id1 = preview.sent[0].id;
    preview.emitEnded({ id: id1, result: "off" });
    act(() => root.querySelector<HTMLButtonElement>("#yui-tab-general")!.click());
    expect(preview.stops).toEqual([{ id: id1 }]);
    // Leaving again sends no duplicate Stop.
    act(() => root.querySelector<HTMLButtonElement>("#yui-tab-voice")!.click());
    act(() => root.querySelector<HTMLButtonElement>("#yui-tab-general")!.click());
    expect(preview.stops).toEqual([{ id: id1 }]);

    // 2. After an unreachable answer, closing the fold sends Stop once.
    act(() => root.querySelector<HTMLButtonElement>("#yui-tab-voice")!.click());
    act(() => within(filler).getByRole("button", { name: "Try Taking a while" }).click());
    const id2 = preview.sent[1].id;
    preview.emitEnded({ id: id2, result: "unreachable" });
    act(() => {
      details.open = false;
      fireEvent(details, new Event("toggle"));
    });
    expect(preview.stops).toEqual([{ id: id1 }, { id: id2 }]);

    // 3. After a failed answer, closing the window (Escape) sends Stop once.
    act(() => {
      details.open = true;
    });
    act(() => within(filler).getByRole("button", { name: "Try Taking a while" }).click());
    const id3 = preview.sent[2].id;
    preview.emitEnded({ id: id3, result: "failed" });
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(onCloseWindow).toHaveBeenCalledTimes(1);
    expect(preview.stops).toEqual([{ id: id1 }, { id: id2 }, { id: id3 }]);
  });

  it("with no receipt within 2000 ms, Try frees the button, sends one Stop, and shows the no-answer note", () => {
    vi.useFakeTimers();
    try {
      setLocale("en");
      const fs = seededFiller({ language: "en" });
      const preview = fakeTryPort();
      const { el: root } = buildRoot(fs, { fillerTry: preview.port });
      const row = root.querySelector<HTMLElement>('[data-kind-row="long_wait"]')!;

      act(() => within(row).getByRole("button", { name: "Try Taking a while" }).click());
      const id1 = preview.sent[0].id;

      act(() => vi.advanceTimersByTime(1999));
      expect(
        within(row)
          .getByRole("button", { name: "Stop Taking a while" })
          .classList.contains("is-playing"),
      ).toBe(true);
      expect(preview.stops).toEqual([]);

      act(() => vi.advanceTimersByTime(1));
      const tryBtn = within(row).getByRole("button", { name: "Try Taking a while" });
      expect(tryBtn.classList.contains("is-playing")).toBe(false);
      expect(preview.stops).toEqual([{ id: id1 }]);
      const live = within(row).getByRole("status");
      expect(live.textContent).toBe("She can't answer right now. Try again in a moment.");
      expect(live.querySelector(".yui-filler-kind__status")?.classList.contains("is-error")).toBe(
        false,
      );
      expect(within(live).queryByRole("button")).toBeNull();

      // Leaving the Voice tab clears the clock before 2000 ms without showing the note or sending a second Stop.
      act(() => tryBtn.click());
      const id2 = preview.sent[1].id;
      act(() => root.querySelector<HTMLButtonElement>("#yui-tab-general")!.click());
      expect(preview.stops).toEqual([{ id: id1 }, { id: id2 }]);
      act(() => vi.advanceTimersByTime(3000));
      expect(preview.stops).toEqual([{ id: id1 }, { id: id2 }]);
      expect(live.textContent).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("after a receipt, 10 s of silence keeps Stop active with no note and no Stop sent", () => {
    vi.useFakeTimers();
    try {
      setLocale("en");
      const fs = seededFiller({ language: "en" });
      const preview = fakeTryPort();
      const { el: root } = buildRoot(fs, { fillerTry: preview.port });
      const row = root.querySelector<HTMLElement>('[data-kind-row="long_wait"]')!;

      act(() => within(row).getByRole("button", { name: "Try Taking a while" }).click());
      const id = preview.sent[0].id;

      act(() => vi.advanceTimersByTime(500));
      preview.emitReceived({ id });
      act(() => vi.advanceTimersByTime(10_000));

      const stopBtn = within(row).getByRole("button", { name: "Stop Taking a while" });
      expect(stopBtn.classList.contains("is-playing")).toBe(true);
      expect(preview.stops).toEqual([]);
      expect(within(row).getByRole("status").textContent).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });
});
