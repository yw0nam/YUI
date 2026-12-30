// @vitest-environment jsdom
/**
 * filler-section.test.tsx — the thinking-filler section of the Voice page: language segment,
 * the seventeen pool textareas, and the store→DOM redraw.
 */

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFillerSettings,
  type FillerSettings,
} from "../../../../../settings/voice/filler-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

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

/** The Voice tab as the panel renders it, with the filler store injected. */
function buildRoot(fillerSettings: FillerSettingsStore) {
  const mount = document.body.appendChild(document.createElement("div"));
  const qc = createQuickControls({ ...defaultQcArgs(mount), fillerSettings });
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
});
