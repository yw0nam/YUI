/** Argument checks the yui.plugins methods share; each throws a TypeError the script sees. */

export function nameOf(method: string, name: unknown): string {
  if (typeof name !== "string") throw new TypeError(`yui.plugins.${method}: name must be a string`);
  return name;
}
