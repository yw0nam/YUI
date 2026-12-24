/** How often the same source and title came in the last seven local days, stored as hashes and numbers. */

import { describe, expect, it } from "vitest";
import type { PersistedStorage } from "../persisted-store";
import { createNewsCountStore, type NewsCounts } from "./news-count-settings";
import { normalizeTitle } from "./title-normalize";

const day = (d: number, h = 12): number => new Date(2026, 11, d, h, 0).getTime();
const HASH_MAIL_HELLO_WORLD = "a550274c21e577ffa917a3f578f4e85821a9a0ebddef3b25cdcd376a33699dac";

function memory(): PersistedStorage<NewsCounts> & { saved: NewsCounts | null } {
  const box = {
    saved: null as NewsCounts | null,
    load: () => box.saved,
    save: (value: NewsCounts) => {
      box.saved = JSON.parse(JSON.stringify(value)) as NewsCounts;
    },
  };
  return box;
}

describe("news-count store", () => {
  it("normalises a title by taking off a leading count, trimming and lowering it", () => {
    expect(normalizeTitle(" (2)  Hello World ")).toBe("hello world");
    expect(normalizeTitle("(12)Hello")).toBe("(12)hello");
    expect(normalizeTitle("HELLO")).toBe("hello");
  });

  it("hashes the source and normalised title and keeps one number per new occurred_at", async () => {
    const storage = memory();
    const store = createNewsCountStore({ storage, now: () => day(24) });
    await store.record("mail", " (2)  Hello World ", day(24, 10));
    await store.record("mail", "HELLO WORLD", day(24, 11));
    await store.record("mail", "HELLO WORLD", day(24, 11));
    await store.record("chat", "HELLO WORLD", day(24, 11));

    const saved = storage.saved!;
    expect(Object.keys(saved)).toHaveLength(2);
    expect(saved[HASH_MAIL_HELLO_WORLD]).toEqual([day(24, 10), day(24, 11)]);
    expect(Object.keys(saved).every((key) => /^[0-9a-f]{64}$/.test(key))).toBe(true);
    const stored = JSON.stringify(saved);
    expect(stored).not.toContain("mail");
    expect(stored).not.toContain("hello");
    expect(await store.count("mail", "hello world", day(24, 11))).toBe(1);
    expect(await store.count("mail", "(3) Hello World", day(24, 10))).toBe(1);
  });

  it("keeps only the last seven local days and clears every hash", async () => {
    let clock = day(24);
    const storage = memory();
    const store = createNewsCountStore({ storage, now: () => clock });
    await store.record("mail", "hello world", day(17)); // 7 days before the 24th: dropped
    await store.record("mail", "hello world", day(18, 0)); // kept
    await store.record("mail", "hello world", day(24, 11)); // kept
    expect(storage.saved![HASH_MAIL_HELLO_WORLD]).toEqual([day(18, 0), day(24, 11)]);

    clock = day(26);
    await store.record("mail", "hello world", day(26, 11));
    expect(storage.saved![HASH_MAIL_HELLO_WORLD]).toEqual([day(24, 11), day(26, 11)]);

    store.clear();
    expect(store.read()).toEqual({});
    expect(storage.saved).toEqual({});
  });
});
