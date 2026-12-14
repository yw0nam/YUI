/** Peek state and exit triggers, tray summon, and the global summon hotkey. */
import type { EventBus } from "../../dispatcher/core/event-bus";
import { createPeekState, type PeekState } from "../../io/window/pet/peek-state";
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

/**
 * Global summon hotkey (Tauri-only — skipped in browser dev). Registers the configured
 * accelerator OS-globally; on fire, show+focus the window then summon input. Registration
 * failure fails soft (summon-hotkey warns, treats as inactive). The returned handle remains
 * stable while the asynchronous Tauri implementation initializes.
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
  const { surfaces, accelerator, log, bus, peek } = deps;
  let summonHotkey: SummonHotkey | null = null;
  let desiredAccelerator = accelerator;
  let disposed = false;
  const handle: SummonHotkey = {
    apply(next) {
      desiredAccelerator = next;
      return summonHotkey?.apply(next) ?? Promise.resolve();
    },
    current: () => summonHotkey?.current() ?? null,
    async dispose() {
      disposed = true;
      await summonHotkey?.dispose();
    },
  };
  if (deps.bound || !isTauri()) return handle;
  void (async () => {
    const { register, unregister, unregisterAll } = await import(
      "@tauri-apps/plugin-global-shortcut"
    );
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    summonHotkey = createSummonHotkey({
      register,
      unregister,
      unregisterAll,
      // On macOS, include background app activation, bring forward (show before hidden).
      focusWindow: async () => {
        await showAndFocusFromSummon({ win: getCurrentWindow(), resume: deps.resume, peek, bus });
      },
      summonInput: () => surfaces.summonInput(),
      isBlocked: deps.isInputBlocked,
      ...(deps.onRegisterFailed ? { onRegisterFailed: deps.onRegisterFailed } : {}),
    });
    if (disposed) return void summonHotkey.dispose();
    await summonHotkey.apply(desiredAccelerator);
  })().catch((err) => log.warn("summon_hotkey_wire_failed", { error: String(err) }));
  return handle;
}
