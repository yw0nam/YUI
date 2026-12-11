// The comparison of the app's release with the backend's.
const DOTTED = /^\d+(\.\d+)*$/;

/** `null` when the backend names no release or the app's own; `"newer"` when it names a greater dotted-integer one. */
export function releaseGap(app: string, backend: string | undefined): "newer" | "differs" | null {
  if (backend === undefined || backend === app) return null;
  if (!DOTTED.test(app) || !DOTTED.test(backend)) return "differs";
  const mine = app.split(".").map(Number);
  const theirs = backend.split(".").map(Number);
  for (let i = 0; i < Math.max(mine.length, theirs.length); i++) {
    const [a, b] = [mine[i] ?? 0, theirs[i] ?? 0];
    if (a !== b) return b > a ? "newer" : "differs";
  }
  return "differs";
}
