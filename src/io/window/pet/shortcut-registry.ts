/**
 * Shared Tauri global-shortcut registration chain: one unregisterAll clear per page, then each
 * binding owns one accelerator and serializes its applies. fail-soft: register is retried
 * briefly (a fast restart races the previous process's registration); a persistent rejection
 * reports onRegisterFailed and stays inactive — never breaks boot/hot-reload.
 */

import { createLogger } from "../../../logger";

const log = createLogger("shortcut-registry");

/** Plugin shortcut event shape — state "Pressed" | "Released". */
export interface ShortcutEvent {
  state: string;
}

export type ShortcutHandler = (event: ShortcutEvent) => void;
export type ShortcutFailHandler = (accelerator: string) => void;

export interface ShortcutRegistryDeps {
  register(accelerator: string, handler: ShortcutHandler): Promise<void>;
  unregister(accelerator: string): Promise<void>;
  /** Releases every shortcut this process holds. */
  unregisterAll(): Promise<void>;
}

export interface ShortcutBinding {
  /** Apply an accelerator: unregister the existing one, then re-register. Empty string = inactive. Never rejects. */
  apply(accelerator: string): Promise<void>;
  /** Currently registered accelerator. null when inactive. */
  current(): string | null;
  /** Unregister (teardown/HMR). */
  dispose(): Promise<void>;
}

export interface ShortcutRegistry {
  /**
   * Creates a binding for one accelerator, chained after the registry's single construction-time
   * clear. `onEvent` receives both Pressed and Released events.
   */
  bind(onEvent: ShortcutHandler, onRegisterFailed?: ShortcutFailHandler): ShortcutBinding;
}

/** Registration attempts and spacing — a fast restart overlaps the process that still holds the key. */
const REGISTER_ATTEMPTS = 6;
const REGISTER_RETRY_MS = 500;

/** Runs `op`, retrying a rejection up to `attempts` times `delayMs` apart; rethrows the last rejection. */
export async function retryOnReject(
  op: () => Promise<void>,
  attempts: number,
  delayMs: number,
): Promise<void> {
  for (let attempt = 1; attempt < attempts; attempt += 1) {
    try {
      return await op();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return op();
}

export function createShortcutRegistry(deps: ShortcutRegistryDeps): ShortcutRegistry {
  // A page reload leaves the previous page's registrations in this process; clear them once
  // before any binding registers, so a later binding never wipes an earlier one.
  const cleared: Promise<void> = deps
    .unregisterAll()
    .catch((err) => log.warn("unregister_all_failed", { error: String(err) }));

  return {
    bind(onEvent, onRegisterFailed) {
      let registered: string | null = null;
      // Serialize apply — keeps hot-reload key mashing from overlapping register/unregister.
      let chain: Promise<void> = cleared;

      async function applyNow(accelerator: string): Promise<void> {
        if (accelerator === (registered ?? "")) return;
        if (registered !== null) {
          try {
            await deps.unregister(registered);
          } catch (err) {
            log.warn("unregister_failed", { accelerator: registered, error: String(err) });
          }
          registered = null;
        }
        if (accelerator === "") {
          log.info("disabled", { reason: "empty_accelerator" });
          return;
        }
        try {
          await retryOnReject(
            () => deps.register(accelerator, onEvent),
            REGISTER_ATTEMPTS,
            REGISTER_RETRY_MS,
          );
          registered = accelerator;
          log.info("registered", { accelerator });
        } catch (err) {
          // Invalid accelerator or held by the OS/another app — stay inactive (fail-soft).
          log.warn("register_failed", { accelerator, error: String(err) });
          onRegisterFailed?.(accelerator);
        }
      }

      return {
        apply(accelerator) {
          chain = chain.then(() => applyNow(accelerator));
          return chain;
        },
        current: () => registered,
        dispose() {
          chain = chain.then(() => applyNow(""));
          return chain;
        },
      };
    },
  };
}
