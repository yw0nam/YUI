/** One transition wait at a time: done once each element's property transition ends, or its duration passes. */

/** Past the longest transition, in case its transitionend never comes. */
const MARGIN_MS = 50;

const toMs = (value: string): number => {
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) return 0;
  return value.trim().endsWith("ms") ? n : n * 1000;
};

const propMs = (el: Element, property: string): number => {
  const style = getComputedStyle(el);
  const durs = style.transitionDuration.split(",").map(toMs);
  const props = style.transitionProperty
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (props.length === 0) return Math.max(0, ...durs);
  const idx = props.indexOf(property);
  if (idx >= 0) return durs[idx % durs.length] ?? 0;
  return props.includes("all") ? Math.max(0, ...durs) : 0;
};

const longestMs = (els: readonly Element[], property: string): number =>
  Math.max(0, ...els.map((el) => propMs(el, property)));

export function createExit(): {
  /** Waits for `els` to finish their `property` transition, then calls `done`; replaces a wait still running. */
  run(els: readonly Element[], done: () => void, property?: string): void;
  /** Drops the running wait: its `done` never runs. */
  cancel(): void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let off = (): void => {};

  function cancel(): void {
    clearTimeout(timer);
    off();
    off = () => {};
  }

  function run(els: readonly Element[], done: () => void, property = "opacity"): void {
    cancel();
    const waiting = new Set<EventTarget>(els);
    const finish = (): void => {
      cancel();
      done();
    };
    const onEnd = (e: Event): void => {
      if ((e as TransitionEvent).propertyName !== property || !e.target) return;
      if (waiting.delete(e.target) && waiting.size === 0) finish();
    };
    for (const el of els) el.addEventListener("transitionend", onEnd);
    off = () => {
      for (const el of els) el.removeEventListener("transitionend", onEnd);
    };
    timer = setTimeout(finish, longestMs(els, property) + MARGIN_MS);
  }

  return { run, cancel };
}
