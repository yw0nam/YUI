/** Drops the entries or windows whose app is excluded now. */

export type AppName = string | null | undefined;

/** Returns the items whose app is not excluded now; every reader applies this one rule. */
export function keepIncluded<T>(
  items: readonly T[],
  appOf: (item: T) => AppName,
  isExcluded: (app: AppName) => boolean,
): T[] {
  return items.filter((item) => !isExcluded(appOf(item)));
}
