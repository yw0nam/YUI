/** Peek state and exit triggers, tray summon, and the global summon and push-to-talk hotkeys. */
import type { EventBus } from "../../dispatcher/core/event-bus";
import { type PushToTalkWireDeps, wirePushToTalk } from "../../features/push-to-talk";
import { createPeekState, type PeekState } from "../../io/window/pet/peek-state";
import { createShortcutRegistry } from "../../io/window/pet/shortcut-registry";
import { createSummonHotkey, type SummonHotkey } from "../../io/window/pet/summon-hotkey";
import { createLogger, type Logger } from "../../logger";
import { isTauri } from "../../tauri-env";
import type { Surfaces } from "../../ui/surfaces/surfaces";

const log = createLogger("wire-summon");

export async function wirePeekExitTriggers(deps: {
  bus: EventBus;
  peek: { active(): boolean; exit(): Promise<void> };
  win: {
    onFocusChanged(handler: (event: { payload: boolean }) => void): Promise<() => void>;
    listen(
      event: "step_aside",
      handler: (event: { payload: { manual: boolean; presentation: boolean } }) => void,
    ): Promise<() => void>;
  };
}): Promise<() => void> {
  const exitPeek = async (): Promise<void> => {
    if (!deps.peek.active()) return;
    await deps.peek.exit();
    deps.bus.push({
      source: "os_event_watcher",
      event_name: "user.peek_exit",
      ts: Date.now(),
    });
  };
  const unlistenFocus = await deps.win.onFocusChanged((event) => {
    if (event.payload) void exitPeek();
  });
  let unlistenAway: (() => void) | undefined;
  try {
    unlistenAway = await deps.win.listen("step_aside", (event) => {
      if (event.payload.manual || event.payload.presentation) void exitPeek();
    });
  } catch (error) {
    unlistenFocus();
    throw error;
  }
  return () => {
    unlistenFocus();
    unlistenAway?.();
  };
}

export async function showAndFocusFromSummon(deps: {
  bus: EventBus;
  /** Clears the Step aside holds before the window is shown. */
  resume: () => Promise<void>;
  peek: { active(): boolean; exit(): Promise<void> };
  win: { show(): Promise<void>; setFocus(): Promise<void> };
}): Promise<void> {
  try {
    await deps.resume();
  } catch (error) {
    log.warn("step_aside_resume_failed", { error: String(error) });
  }
  await deps.win.show();
  if (deps.peek.active()) {
    await deps.peek.exit();
    deps.bus.push({
      source: "user_input_source",
      event_name: "user.peek_exit",
      ts: Date.now(),
    });
  }
  await deps.win.setFocus();
}

export async function wirePeek(deps: {
  bus: EventBus;
  register: (teardown: () => void) => void;
  ensureActive: () => void;
}): Promise<PeekState | null> {
  const { bus, register, ensureActive } = deps;
  if (!isTauri()) return null;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  ensureActive();
  const win = getCurrentWindow();
  const peekState = createPeekState({ getWindow: getCurrentWindow });
  register(() => void peekState.dispose());
  const disposePeekExitTriggers = await wirePeekExitTriggers({
    bus,
    peek: peekState,
    win: {
      onFocusChanged: (handler) => win.onFocusChanged(handler),
      listen: (event, handler) => win.listen(event, handler),
    },
  });
  register(disposePeekExitTriggers);
  ensureActive();
  return peekState;
}

/** A hotkey handle whose accelerator can change at runtime; no-op outside Tauri and on bound windows. */
export interface ShortcutHandle {
  apply(accelerator: string): Promise<void>;
  current(): string | null;
  dispose(): Promise<void>;
}

function createDeferredShortcut(initial: string): {
  handle: ShortcutHandle;
  attach(binding: ShortcutHandle): void;
} {
  let binding: ShortcutHandle | null = null;
  let desired = initial;
  let disposed = false;
  return {
    handle: {
      apply(next) {
        desired = next;
        return binding?.apply(next) ?? Promise.resolve();
      },
      current: () => binding?.current() ?? null,
      async dispose() {
        disposed = true;
        await binding?.dispose();
      },
    },
    attach(next) {
      binding = next;
      if (disposed) void next.dispose();
      else void next.apply(desired);
    },
  };
}

/**
 * Global shortcuts (Tauri-only — skipped in browser dev and on bound pet windows). Registers
 * the summon and push-to-talk accelerators OS-globally through one shared registry; registration
 * failure fails soft (warns, treats the accelerator as inactive).
 */
export function wireGlobalShortcuts(deps: {
  bound?: boolean;
  surfaces: Pick<Surfaces, "summonInput">;
  bus: EventBus;
  /** Clears the Step aside holds before the window is shown. */
  resume: () => Promise<void>;
  peek: { active(): boolean; exit(): Promise<void> };
  summonAccelerator: string;
  /** Something else owns her attention right now (an entrance walk, a fall): stay quiet. */
  isInputBlocked?: () => boolean;
  /** The summon accelerator failed to register after every retry (OS/another app holds it). */
  onSummonRegisterFailed?: (accelerator: string) => void;
  pushToTalk?: Omit<PushToTalkWireDeps, "registry">;
  log: Logger;
}): { summonHotkey: SummonHotkey; pushToTalk: ShortcutHandle } {
  const summon = createDeferredShortcut(deps.summonAccelerator);
  const pushToTalk = createDeferredShortcut(deps.pushToTalk?.accelerator ?? "");
  if (deps.bound || !isTauri()) {
    return { summonHotkey: summon.handle, pushToTalk: pushToTalk.handle };
  }
  void (async () => {
    const [plugin, { getCurrentWindow }] = await Promise.all([
      import("@tauri-apps/plugin-global-shortcut"),
      import("@tauri-apps/api/window"),
    ]);
    const registry = createShortcutRegistry(plugin);
    const summonHotkey = createSummonHotkey({
      registry,
      // On macOS, include background app activation, bring forward (show before hidden).
      focusWindow: async () => {
        await showAndFocusFromSummon({
          win: getCurrentWindow(),
          resume: deps.resume,
          peek: deps.peek,
          bus: deps.bus,
        });
      },
      summonInput: () => deps.surfaces.summonInput(),
      isBlocked: deps.isInputBlocked,
      ...(deps.onSummonRegisterFailed ? { onRegisterFailed: deps.onSummonRegisterFailed } : {}),
    });
    summon.attach(summonHotkey);
    if (deps.pushToTalk) {
      pushToTalk.attach(wirePushToTalk({ registry, ...deps.pushToTalk }));
    }
  })().catch((err) => deps.log.warn("global_shortcut_wire_failed", { error: String(err) }));
  return { summonHotkey: summon.handle, pushToTalk: pushToTalk.handle };
}

/**
 * Global summon hotkey (Tauri-only — skipped in browser dev). Registers the configured
 * accelerator OS-globally; on fire, show+focus the window then summon input. Registration
 * failure fails soft (the shared registry warns and treats it as inactive). The returned handle
 * remains stable while the asynchronous Tauri implementation initializes.
 */
export function wireSummonHotkey(deps: {
  bound?: boolean;
  surfaces: Pick<Surfaces, "summonInput">;
  bus: EventBus;
  /** Clears the Step aside holds before the window is shown. */
  resume: () => Promise<void>;
  peek: { active(): boolean; exit(): Promise<void> };
  accelerator: string;
  /** Something else owns her attention right now (an entrance walk, a fall): stay quiet. */
  isInputBlocked?: () => boolean;
  /** The accelerator failed to register after every retry (OS/another app holds it). */
  onRegisterFailed?: (accelerator: string) => void;
  log: Logger;
}): SummonHotkey {
  return wireGlobalShortcuts({
    bound: deps.bound,
    surfaces: deps.surfaces,
    bus: deps.bus,
    resume: deps.resume,
    peek: deps.peek,
    summonAccelerator: deps.accelerator,
    isInputBlocked: deps.isInputBlocked,
    onSummonRegisterFailed: deps.onRegisterFailed,
    log: deps.log,
  }).summonHotkey;
}
