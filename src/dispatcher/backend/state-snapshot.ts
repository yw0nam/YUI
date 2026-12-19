/** One canonical StateSnapshot reader: core() feeds Push, read() feeds Pull and loopback HTTP. */

/** Builds the one state reader over the window's owners. */
export function createStateReader(_ports: unknown): {
  core(nowMs?: number): unknown;
  read(): Promise<unknown>;
} {
  return { core: () => ({}), read: async () => ({}) };
}
