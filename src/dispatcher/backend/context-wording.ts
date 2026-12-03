/**
 * Single-pass `{{var}}` template interpolation and unknown-placeholder inspection shared by
 * `client_context` rendering and Developer Tools validation.
 */

export const PLACEHOLDER_RE = /\{\{([^{}]*)\}\}/g;

/** Replaces exact own keys in `values` once without re-parsing substituted values. */
export function interpolateWording(template: string, values: Record<string, string>): string {
  return template.replace(PLACEHOLDER_RE, (match, key: string) =>
    Object.hasOwn(values, key) ? values[key] : match,
  );
}

/** Returns unique `{{...}}` tokens whose inner text is not an exact member of `allowed`. */
export function findUnknownPlaceholders(template: string, allowed: readonly string[]): string[] {
  const unknown: string[] = [];
  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    const token = match[0];
    const key = match[1];
    if (!allowed.includes(key) && !unknown.includes(token)) unknown.push(token);
  }
  return unknown;
}
