/** The voice schema subset: a value that fits a provider's schema, or undefined. */

import type { VoiceSchema, VoiceSchemaProperty } from "../../../contract";

/** Rules 4 and 5: the property's own shape. */
function fitsProperty(property: VoiceSchemaProperty, value: unknown): boolean {
  if (property.type === "string") {
    if (typeof value !== "string") return false;
    if (property.maxLength !== undefined && [...value].length > property.maxLength) return false;
    return property.enum === undefined || property.enum.includes(value);
  }
  if (!Array.isArray(value)) return false;
  if (property.maxItems !== undefined && value.length > property.maxItems) return false;
  return value.every((item) => typeof item === "string" && property.items.enum.includes(item));
}

/** The value when it is valid against `schema`, else undefined; nothing is trimmed or repaired. */
export function validVoice(
  schema: VoiceSchema,
  value: unknown,
): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const voice = value as Record<string, unknown>;
  const keys = Object.keys(voice);
  if (!keys.every((key) => Object.hasOwn(schema.properties, key))) return undefined;
  if (!schema.required.every((name) => Object.hasOwn(voice, name))) return undefined;
  if (!keys.every((key) => fitsProperty(schema.properties[key], voice[key]))) return undefined;
  return voice;
}
