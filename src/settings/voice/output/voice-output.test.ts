/** voice-output.test.ts — whether her voice is on, with a Focus holding it off until it ends. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFlagSettings, type PersistedStorage } from "../../persisted-store";
import { createRestSettings, type RestRecord } from "../../rest/rest-settings";
import { createVoiceOutput } from "./voice-output";

function memoryStorage<T>(): PersistedStorage<T> {
  let saved: T | null = null;
  return {
    load: () => saved,
    save: (s) => {
      saved = s;
    },
  };
}

const T0 = 1_800_000_000_000;
const MIN = 60_000;

function setup() {
  const ttsSettings = createFlagSettings(true, { storage: memoryStorage() });
  const restSettings = createRestSettings({ storage: memoryStorage<RestRecord>() });
  const voice = createVoiceOutput({ ttsSettings, restSettings });
  return { ttsSettings, restSettings, voice };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createVoiceOutput", () => {
  it("reads off while a Focus holds it, and subscribers are told when the Focus ends and it reads on", () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const { restSettings, voice } = setup();
    restSettings.start("focus_25");
    restSettings.setVoiceOff(true);
    const calls: number[] = [];
    voice.subscribe(() => calls.push(Date.now()));

    const during = voice.get();
    vi.advanceTimersByTime(25 * MIN);

    expect([during, calls, voice.get()]).toEqual([
      { enabled: false },
      [T0 + 25 * MIN],
      { enabled: true },
    ]);
  });

  it("turning it on in a held Focus releases the hold", () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const { restSettings, voice } = setup();
    restSettings.start("focus_25");
    restSettings.setVoiceOff(true);
    const held = [voice.get(), voice.isHeldByFocus()];

    voice.setEnabled(true);

    expect([held, voice.get(), voice.isHeldByFocus(), restSettings.get()?.voiceOff]).toEqual([
      [{ enabled: false }, true],
      { enabled: true },
      false,
      undefined,
    ]);
  });

  it("turned off in Settings during a Focus it stays off after the Focus, and isHeldByFocus is then false", () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const { ttsSettings, restSettings, voice } = setup();
    restSettings.start("focus_25");
    restSettings.setVoiceOff(true);
    const held = [voice.get(), voice.isHeldByFocus()];

    voice.setEnabled(false);
    const switchedOff = [voice.get(), voice.isHeldByFocus()];
    vi.advanceTimersByTime(25 * MIN);

    expect([held, switchedOff, voice.get(), voice.isHeldByFocus(), ttsSettings.get()]).toEqual([
      [{ enabled: false }, true],
      [{ enabled: false }, false],
      { enabled: false },
      false,
      { enabled: false },
    ]);
  });
});
