/** The hotkeys.json accelerator type and its validation. */
import { assertValid, ConfigError, isObject } from "./shared";

/** configs/hotkeys.json — OS global-hotkey accelerators. */
export interface HotkeysConfig {
  /** Global summon input (e.g. "CmdOrCtrl+Shift+Y"). Empty string / no key = disabled. */
  summon_global: string;
  /** Global hold-to-record push-to-talk (e.g. "CmdOrCtrl+Shift+Space"). Empty string / no key = disabled. */
  push_to_talk: string;
}

function accelerator(raw: Record<string, unknown>, key: string, issues: string[]): string {
  const v = raw[key];
  if (v === undefined || v === "") {
    // Missing key / empty string = disabled.
    return "";
  }
  if (typeof v !== "string") {
    issues.push(`${key} must be a string (got: ${JSON.stringify(v)})`);
    return "";
  }
  // Accelerator syntax validation is the plugin/OS's job at registration time — pass here (fail-soft).
  return v;
}

export function validateHotkeys(file: string, raw: unknown): HotkeysConfig {
  if (!isObject(raw)) throw new ConfigError(file, ["not an object"]);
  const issues: string[] = [];

  const summon_global = accelerator(raw, "summon_global", issues);
  const push_to_talk = accelerator(raw, "push_to_talk", issues);

  assertValid(file, issues);
  return { summon_global, push_to_talk };
}
