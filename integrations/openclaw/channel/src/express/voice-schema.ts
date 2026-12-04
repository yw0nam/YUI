// The voice schema subset a chat publishes, and the first violation of a cue's voice against it.
export type VoiceSchemaProperty =
  | { type: "string"; description: string; maxLength?: number; enum?: string[] }
  | { type: "array"; description: string; items: { type: "string"; enum: string[] }; maxItems?: number };

export type VoiceSchema = {
  type: "object";
  properties: Record<string, VoiceSchemaProperty>;
  required: string[];
  additionalProperties: false;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function readableProperty(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.type === "string") {
    if (value.maxLength !== undefined && typeof value.maxLength !== "number") return false;
    if (value.enum !== undefined && !isStrings(value.enum)) return false;
    return true;
  }
  if (value.type === "array") {
    if (!isRecord(value.items) || !isStrings(value.items.enum)) return false;
    if (value.maxItems !== undefined && typeof value.maxItems !== "number") return false;
    return true;
  }
  return false;
}

/** The schema a chat published, or null when it is not of the subset. */
export function readableSchema(payload: unknown): VoiceSchema | null {
  if (!isRecord(payload) || !isRecord(payload.properties)) return null;
  if (!isStrings(payload.required)) return null;
  if (!Object.values(payload.properties).every(readableProperty)) return null;
  return payload as VoiceSchema;
}

/** The first way `value` leaves `schema`, or null when it is valid. */
export function voiceFault(schema: VoiceSchema, value: unknown): string | null {
  if (!isRecord(value)) return "voice is not an object";
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(schema.properties, key)) return `voice.${key} is not a known field`;
  }
  for (const name of schema.required) {
    if (!Object.hasOwn(value, name)) return `voice.${name} is required`;
  }
  for (const [name, property] of Object.entries(schema.properties)) {
    if (!Object.hasOwn(value, name)) continue;
    const given = value[name];
    if (property.type === "string") {
      if (typeof given !== "string") return `voice.${name} is not a string`;
      if (property.maxLength !== undefined && [...given].length > property.maxLength)
        return `voice.${name} is longer than ${property.maxLength} characters`;
      if (property.enum && !property.enum.includes(given)) return `voice.${name} is not an allowed value`;
    } else {
      if (!Array.isArray(given)) return `voice.${name} is not an array`;
      if (property.maxItems !== undefined && given.length > property.maxItems)
        return `voice.${name} has more than ${property.maxItems} items`;
      for (let index = 0; index < given.length; index += 1) {
        if (typeof given[index] !== "string") return `voice.${name}[${index}] is not a string`;
        if (!property.items.enum.includes(given[index])) return `voice.${name}[${index}] is not an allowed value`;
      }
    }
  }
  return null;
}
