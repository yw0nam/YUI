/**
 * Global summon hotkey — registers the configs/hotkeys.json accelerator as an OS-wide
 * shortcut and, when fired, brings the window forward and summons the input.
 *
 * Registration and its fail-soft retry live in the shared shortcut registry; this module keeps
 * only the Pressed-only summon handler.
 */

import { createLogger } from "../../../logger";
import type { ShortcutBinding, ShortcutRegistry } from "./shortcut-registry";

const log = createLogger("summon-hotkey");

export interface SummonHotkeyDeps {
  registry: ShortcutRegistry;
  /** Bring the window forward + focus (including activating the app from the background). */
  focusWindow(): Promise<void>;
  summonInput(): void;
  /** Something else owns her attention right now (an entrance walk, a fall): stay quiet. */
  isBlocked?(): boolean;
  /** The accelerator failed to register after every retry (OS/another app holds it). */
  onRegisterFailed?(accelerator: string): void;
}

export type SummonHotkey = ShortcutBinding;

export function createSummonHotkey(deps: SummonHotkeyDeps): SummonHotkey {
  // Only one focus+summon cycle at a time; a repeat while it runs would ask for focus again.
  let inFlight = false;

  function onTrigger(event: { state: string }): void {
    if (event.state !== "Pressed") return;
    if (deps.isBlocked?.()) return;
    if (inFlight) return;
    inFlight = true;
    // Even re-firing from another app always brings the window forward; summonInput is idempotent.
    void deps
      .focusWindow()
      .catch((err) => log.warn("focus_failed", { error: String(err) }))
      .then(() => {
        deps.summonInput();
      })
      .finally(() => {
        inFlight = false;
      });
  }

  return deps.registry.bind(onTrigger, deps.onRegisterFailed);
}
