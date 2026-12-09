/** The device-wide Mood switch under yui.mood-enabled, on by default. */
import { createFlagSettings, localStorageStore, type PersistedStorage } from "../persisted-store";

/** Whether a Mood lasts at all: set_mood, the mood: line, the stage foot and the resting face. Default ON. */
export const createMoodSwitch = (
  storage: PersistedStorage<{ enabled: boolean }> = localStorageStore("yui.mood-enabled"),
) => createFlagSettings(true, { storage });
