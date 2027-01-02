/** Argument checks the yui.plugins methods share; each throws a TypeError the script sees. */

export function nameOf(method: string, name: unknown): string {
  if (typeof name !== "string") throw new TypeError(`yui.plugins.${method}: name must be a string`);
  return name;
}

/** Reads the optional opts.why of an add or remove; omitted or empty is undefined. */
export function whyOf(method: "add" | "remove", opts: unknown): string | undefined {
  // QuickJS hands an omitted trailing argument over as null or undefined.
  if (opts === undefined || opts === null) return undefined;
  if (typeof opts !== "object" || Array.isArray(opts))
    throw new TypeError(`yui.plugins.${method}: opts must be an object`);
  const why = (opts as { why?: unknown }).why;
  if (why !== undefined && typeof why !== "string")
    throw new TypeError(`yui.plugins.${method}: why must be a string`);
  return why === undefined || why === "" ? undefined : why;
}
