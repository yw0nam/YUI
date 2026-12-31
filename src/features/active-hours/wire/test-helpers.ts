/** Shared fixtures for the active-hours wire tests: her real bubble over the persisted stores and a fake clock. */

import { vi } from "vitest";
import type { UtteranceIdentity } from "../../../contract";
import { createActiveHoursSettings } from "../../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../../settings/active-hours/base-pace-settings";
import type { BubbleDisplay } from "../../../settings/appearance/bubble-display-settings";
import { createAgentSettings } from "../../../settings/backend/agent-settings";
import type { PersistedStorage } from "../../../settings/persisted-store";
import { createRestSettings } from "../../../settings/rest/rest-settings";
import { createProactiveGapStore } from "../../../settings/settings-stores";
import { setLocale } from "../../../ui/i18n";
import { createSurfaces } from "../../../ui/surfaces/surfaces";
import { noTool } from "../../../ui/surfaces/test-helpers";
import { createWindowActiveHours } from "../dispatcher/window-active-hours";

export const DWELL_MS = 5000;

export type UtteranceEndListener = (
  identity: UtteranceIdentity,
  ended: "complete" | "interrupted",
) => void;

export const memoryStorage = <T>(): PersistedStorage<T> => {
  let saved: T | null = null;
  return {
    load: () => saved,
    save: (s) => {
      saved = s;
    },
  };
};

const disposers: (() => void)[] = [];

/** Starts the fake clock, the English locale and reduced motion; call in beforeEach. */
export function setUpFakeTime(): void {
  setLocale("en");
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 19, 10, 0));
  // Under reduced motion a line shows whole, so its end is not held back by the typing.
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
}

/** Disposes the windows the tests built and restores the globals; call in afterEach. */
export function tearDownFakeTime(): void {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
}

/** Main's window: her bubble on the page, the Rest stores and a voice whose utterance ends tests fire. */
export function mountWindow(
  opts: { display?: BubbleDisplay; voiceAvailable?: () => boolean } = {},
) {
  type Reasoning = { text: string; live: boolean };
  let onReasoning: (state: Reasoning) => void = () => {};
  const surfaces = createSurfaces({
    reasoning: {
      get: () => ({ text: "", live: false }),
      subscribe: (cb) => {
        onReasoning = cb;
        return () => {};
      },
    },
    tool: noTool,
    mount: document.body,
    dwellMs: DWELL_MS,
    compact: true,
    bubbleDisplay: () => opts.display ?? "recede",
    voiceAvailable: opts.voiceAvailable ?? (() => true),
  });
  const restSettings = createRestSettings({ storage: memoryStorage() });
  const activeHours = createWindowActiveHours({
    activeHoursSettings: createActiveHoursSettings({ storage: memoryStorage() }),
    basePaceSettings: createBasePaceSettings({ storage: memoryStorage() }),
    agentSettings: createAgentSettings({ storage: memoryStorage() }),
    proactiveGapSettings: createProactiveGapStore(memoryStorage()),
    restSettings,
  });
  const ends = new Set<UtteranceEndListener>();
  const voice = {
    onUtteranceEnd: (cb: UtteranceEndListener) => {
      ends.add(cb);
      return () => ends.delete(cb);
    },
  };
  disposers.push(surfaces.dispose, activeHours.dispose);
  const buttons = () => [
    ...document.querySelectorAll<HTMLButtonElement>(".yui-bubble__speech-action button"),
  ];
  return {
    surfaces,
    restSettings,
    activeHours,
    voice,
    think: (state: Reasoning) => onReasoning(state),
    endUtterance: (identity: UtteranceIdentity, ended: "complete" | "interrupted" = "complete") => {
      for (const cb of ends) cb(identity, ended);
    },
    buttons,
    labels: () => buttons().map((b) => b.textContent),
    press: (label: string) =>
      buttons()
        .find((b) => b.textContent === label)!
        .click(),
    isVisible: () => document.querySelector(".yui-bubble")!.classList.contains("is-visible"),
    register: (dispose: () => void) => {
      disposers.push(dispose);
    },
  };
}
