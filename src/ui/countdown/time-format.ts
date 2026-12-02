/** A duration in whole seconds as m:ss, the Ask window's time form. */
export function formatMmss(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The whole seconds left until `expiresAt`, never below zero. */
export function secondsLeft(expiresAt: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

/** The milliseconds from `now` until the next whole second before `expiresAt`; 0 once it has passed. */
export function untilNextSecond(expiresAt: number, now = Date.now()): number {
  const left = expiresAt - now;
  return left <= 0 ? 0 : left - (Math.ceil(left / 1000) - 1) * 1000;
}
