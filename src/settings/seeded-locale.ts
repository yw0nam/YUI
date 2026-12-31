/** Reseeds entries whose text still equals a seed with the same id's text in the next locale. */

export function reseedLocale<T extends { id: string }, K extends keyof T>(
  entries: readonly T[],
  seedLists: readonly (readonly T[])[],
  next: readonly T[],
  textFields: readonly K[],
): T[] {
  const textKey = (entry: T): string =>
    JSON.stringify([entry.id, ...textFields.map((field) => entry[field])]);
  const nextById = new Map(next.map((entry) => [entry.id, entry]));
  const seedText = new Set(seedLists.flatMap((list) => list.map(textKey)));
  return entries.map((entry) => {
    const nextEntry = nextById.get(entry.id);
    if (!nextEntry || !seedText.has(textKey(entry))) return entry;
    const out = { ...entry };
    for (const field of textFields) out[field] = nextEntry[field];
    return out;
  });
}
