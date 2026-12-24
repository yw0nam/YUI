/** Waits a script's setTimeout callbacks hold: their ids, host timers, QuickJS handles and returned promises. */

import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten-core";

export function createScriptTimers(
  context: QuickJSContext,
  runDue: (due: () => QuickJSHandle | undefined) => void,
) {
  const timers = new Map<number, { timer: ReturnType<typeof setTimeout>; held: QuickJSHandle[] }>();
  const returned = new Set<QuickJSHandle>();
  let lastTimer = 0;

  const dropTimer = (id: number) => {
    const entry = timers.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    for (const handle of entry.held) handle.dispose();
    timers.delete(id);
  };

  const fire = (id: number): QuickJSHandle | undefined => {
    const held = timers.get(id)?.held ?? [];
    const [callback, ...args] = held;
    if (!callback) return undefined;
    // Out of the map first: a callback that clears its own timer must not free itself.
    timers.delete(id);
    const called = context.callFunction(callback, context.undefined, ...args);
    for (const handle of held) handle.dispose();
    if (called.error) return called.error;
    const state = context.getPromiseState(called.value);
    if (state.type === "rejected") {
      called.value.dispose();
      return state.error;
    }
    if (state.type === "fulfilled") {
      if (!state.notAPromise) state.value.dispose();
      called.value.dispose();
    } else {
      returned.add(called.value);
    }
    return undefined;
  };

  const install = () => {
    const set = context.newFunction("setTimeout", (callback, delay, ...args) => {
      if (!callback || context.typeof(callback) !== "function") {
        throw new TypeError("setTimeout: the first argument must be a function");
      }
      const id = ++lastTimer;
      const ms = delay ? context.getNumber(delay) : 0;
      timers.set(id, {
        timer: setTimeout(() => runDue(() => fire(id)), ms),
        held: [callback, ...args].map((handle) => handle.dup()),
      });
      return context.newNumber(id);
    });
    const clear = context.newFunction("clearTimeout", (id) => {
      if (id) dropTimer(context.getNumber(id));
    });
    context.setProp(context.global, "setTimeout", set);
    context.setProp(context.global, "clearTimeout", clear);
    set.dispose();
    clear.dispose();
  };

  const waiting = () => timers.size > 0;

  const takeRejection = (): QuickJSHandle | undefined => {
    for (const handle of [...returned]) {
      const state = context.getPromiseState(handle);
      if (state.type === "pending") continue;
      returned.delete(handle);
      if (state.type === "rejected") {
        handle.dispose();
        return state.error;
      }
      if (!state.notAPromise) state.value.dispose();
      handle.dispose();
    }
    return undefined;
  };

  const dispose = () => {
    for (const id of [...timers.keys()]) dropTimer(id);
    for (const handle of returned) handle.dispose();
    returned.clear();
  };

  return { install, waiting, takeRejection, dispose };
}
