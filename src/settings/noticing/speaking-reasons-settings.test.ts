// @vitest-environment jsdom
/** speaking-reasons-settings.test.ts — each character's speaking reasons: seeds, locale sync, expiry, the agent's whole-list write without a quiet switch. */

import { beforeEach, describe, expect, it } from "vitest";
import { applyPatch, readDocument } from "../agent-access/document";
import { createSettingsStores } from "../settings-stores";

beforeEach(() => {
  localStorage.clear();
});

interface Row {
  id: string;
  label: string;
  applies: string;
  skips: string;
  does?: string;
  timing: "urgent" | "now" | "break";
  readiness: "low" | "normal" | "high";
  enabled: boolean;
  by?: "agent";
  until?: string;
  rest_until?: string;
  once?: true;
}

/** The starting reasons of every language: id, timing and readiness. */
const SEEDS = [
  ["again", "now", "normal"],
  ["stuck", "now", "normal"],
  ["missed", "now", "high"],
  ["repeat", "break", "normal"],
  ["danger", "urgent", "high"],
  ["heart", "break", "normal"],
  ["late", "break", "normal"],
  ["share", "break", "normal"],
];

describe("speakingReasonsSettings", () => {
  it.each([
    "en",
    "ko",
    "ja",
  ] as const)("seeds eight valid reasons in %s that each say what she does", async (locale) => {
    const stores = createSettingsStores({ locale });
    const { entries } = stores.speakingReasonsSettings.get();

    expect(entries.map((r) => [r.id, r.timing, r.readiness])).toEqual(SEEDS);
    expect(entries.filter((r) => !r.does?.trim() || !r.enabled)).toEqual([]);
    expect((await applyPatch(stores, { character: { speaking_reasons: entries } })).direct).toEqual(
      { "character.speaking_reasons": "ok" },
    );
  });

  it("adds no reason past 30, whichever window asks", () => {
    const reasons = createSettingsStores({ locale: "en" }).speakingReasonsSettings;
    for (let i = 0; i < 22; i++) reasons.addReason();
    expect(reasons.get().entries).toHaveLength(30);

    expect(reasons.addReason()).toBeNull();
    expect(reasons.get().entries).toHaveLength(30);
  });

  it("keeps fields written by another window when a stale instance writes", () => {
    const first = createSettingsStores({ locale: "en" });
    const second = createSettingsStores({ locale: "en" });

    first.speakingReasonsSettings.updateReason("stuck", { label: "Changed here" });
    second.speakingReasonsSettings.updateReason("again", { label: "Changed elsewhere" });
    const fresh = createSettingsStores({ locale: "en" });

    expect(fresh.speakingReasonsSettings.get().entries.find((r) => r.id === "stuck")?.label).toBe(
      "Changed here",
    );
    expect(fresh.speakingReasonsSettings.get().entries.find((r) => r.id === "again")?.label).toBe(
      "Changed elsewhere",
    );
  });

  it("switches untouched seed text to the new locale and keeps an edited row", () => {
    const reasons = createSettingsStores({ locale: "ko" }).speakingReasonsSettings;

    reasons.updateReason("stuck", { label: "My own reason" });
    reasons.syncLocale("en");

    const rows = reasons.get().entries;
    expect(rows.find((r) => r.id === "again")).toMatchObject({
      label: "Looking for something again",
      does: "Find when I last had it open and in which app, and tell me",
    });
    expect(rows.find((r) => r.id === "stuck")?.label).toBe("My own reason");
  });

  it("keeps a live row until its day passes without writing it, then drops dead rows on the next write, and removes a one-use row when it is spent", () => {
    let now = new Date(2026, 11, 27, 12).getTime();
    const reasons = createSettingsStores({ locale: "en", now: () => now }).speakingReasonsSettings;
    reasons.updateReason("again", { until: "2026-12-27" });
    reasons.updateReason("stuck", { once: true });
    const stored = () =>
      JSON.parse(localStorage.getItem("yui.speaking-reasons") ?? "null") as {
        entries: { id: string }[];
      };

    expect(reasons.get().entries.map((r) => r.id)).toContain("again");
    expect(stored().entries.map((r) => r.id)).toContain("again");
    now = new Date(2026, 11, 28, 0, 1).getTime();
    expect(reasons.current().entries.map((r) => r.id)).not.toContain("again");
    expect(stored().entries.map((r) => r.id)).toContain("again");
    expect(reasons.get().entries.map((r) => r.id)).not.toContain("again");
    expect(stored().entries.map((r) => r.id)).toContain("again");

    reasons.spend("stuck");
    expect(reasons.get().entries.map((r) => r.id)).not.toContain("stuck");
    reasons.updateReason("missed", { label: "Next" });
    expect(stored().entries.map((r) => r.id)).not.toContain("again");
  });

  it("takes the whole list from the agent, keeping the store's by on unchanged rows, marking added and changed rows and removing omitted ones", async () => {
    const stores = createSettingsStores({ locale: "en" });
    const character = readDocument(stores).character as { speaking_reasons: Row[] };
    expect(character.speaking_reasons).toEqual(expect.any(Array));

    const seeds = character.speaking_reasons;
    const added: Row = {
      id: "trip",
      label: "A flight or hotel page is open",
      applies: "A page for booking a flight or a hotel is open.",
      skips: "I already told you once.",
      does: "Check the booking page again.",
      timing: "now",
      readiness: "normal",
      enabled: true,
      until: "2099-01-01",
      once: true,
    };
    const next: Row[] = [
      { ...seeds.find((r) => r.id === "again")!, by: "agent" },
      { ...seeds.find((r) => r.id === "stuck")!, label: "Stuck on the same error" },
      seeds.find((r) => r.id === "late")!,
      added,
    ];

    expect(await applyPatch(stores, { character: { speaking_reasons: next } })).toEqual({
      direct: { "character.speaking_reasons": "ok" },
      allow: [],
    });

    const after = (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons;
    expect(after.map((r) => ({ id: r.id, by: r.by }))).toEqual([
      { id: "again", by: undefined },
      { id: "stuck", by: "agent" },
      { id: "late", by: undefined },
      { id: "trip", by: "agent" },
    ]);
    expect(after.find((r) => r.id === "trip")).toEqual({ ...added, by: "agent" });

    expect(await applyPatch(stores, { character: { speaking_reasons: next } })).toEqual({
      direct: { "character.speaking_reasons": "ok" },
      allow: [],
    });
    expect(
      (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons.map((r) => ({
        id: r.id,
        by: r.by,
      })),
    ).toEqual([
      { id: "again", by: undefined },
      { id: "stuck", by: "agent" },
      { id: "late", by: undefined },
      { id: "trip", by: "agent" },
    ]);
  });

  type Case = [
    name: string,
    dated: boolean,
    build: (base: Row, rows: (n: number) => Row[]) => Row | Row[],
    expected: "ok" | "error",
  ];
  const cases: Case[] = [
    ["a list of 30 rows", false, (_base, rows) => rows(30), "ok"],
    ["a list of 31 rows", false, (_base, rows) => rows(31), "error"],
    [
      "a repeated id",
      false,
      (_base, rows) => {
        const [row] = rows(1);
        return [row!, row!];
      },
      "error",
    ],
    ["an id past 64 characters", false, (base) => ({ ...base, id: "a".repeat(65) }), "error"],
    ["a label past 80 characters", false, (base) => ({ ...base, label: "a".repeat(81) }), "error"],
    [
      "applies past 500 characters",
      false,
      (base) => ({ ...base, applies: "a".repeat(501) }),
      "error",
    ],
    ["skips past 500 characters", false, (base) => ({ ...base, skips: "a".repeat(501) }), "error"],
    ["a blank label", false, (base) => ({ ...base, label: "  " }), "error"],
    ["a blank applies", false, (base) => ({ ...base, applies: "  " }), "error"],
    ["z_none as an id", false, (base) => ({ ...base, id: "z_none" }), "ok"],
    [
      "the largest row",
      false,
      (base) => ({
        ...base,
        id: "a".repeat(64),
        label: "a".repeat(80),
        applies: "a".repeat(500),
        skips: "a".repeat(500),
      }),
      "ok",
    ],
    [
      "a disabled row with no label and applies",
      false,
      (base) => ({ ...base, enabled: false, label: "", applies: "" }),
      "ok",
    ],
    ["an until date in the past", true, (base) => ({ ...base, until: "2026-12-26" }), "error"],
    ["an until date today", true, (base) => ({ ...base, until: "2026-12-27" }), "ok"],
    [
      "a missing does",
      false,
      (base) => {
        const { does: _dropped, ...rest } = base;
        return rest as unknown as Row;
      },
      "error",
    ],
    ["does past 500 characters", false, (base) => ({ ...base, does: "a".repeat(501) }), "error"],
    ["does of 500 characters", false, (base) => ({ ...base, does: "a".repeat(500) }), "ok"],
  ];
  it.each(
    cases,
  )("answers %s on the speaking-reasons list", async (_name, dated, build, expected) => {
    const stores = createSettingsStores({
      locale: "en",
      ...(dated ? { now: () => new Date(2026, 11, 27, 12).getTime() } : {}),
    });
    const base: Row = {
      id: "r1",
      label: "Reason",
      applies: "It applies.",
      skips: "It skips.",
      does: "",
      timing: "now",
      readiness: "normal",
      enabled: true,
    };
    const rows = (count: number): Row[] =>
      Array.from({ length: count }, (_, i) => ({ ...base, id: `r${i}` }));

    const built = build(base, rows);
    const result = await applyPatch(stores, {
      character: { speaking_reasons: Array.isArray(built) ? built : [built] },
    });
    expect(result.direct).toEqual({
      "character.speaking_reasons":
        expected === "ok" ? "ok" : "error: invalid character.speaking_reasons",
    });
  });

  it("drops a rest date of today or earlier when the list is read and keeps a later one", async () => {
    const now = new Date(2026, 11, 27, 12).getTime();
    const stores = createSettingsStores({ locale: "en", now: () => now });
    const base: Row = {
      id: "rest",
      label: "Reason",
      applies: "It applies.",
      skips: "It skips.",
      does: "",
      timing: "now",
      readiness: "normal",
      enabled: true,
    };
    const restOf = async (rest_until: string) => {
      expect(
        (await applyPatch(stores, { character: { speaking_reasons: [{ ...base, rest_until }] } }))
          .direct,
      ).toEqual({ "character.speaking_reasons": "ok" });
      return (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons[0]
        ?.rest_until;
    };

    expect([
      await restOf("2026-12-28"),
      await restOf("2026-12-27"),
      await restOf("2026-12-26"),
    ]).toEqual(["2026-12-28", undefined, undefined]);
  });

  it("keeps an urgent row only while its conditions stay and the agent does not switch it on", async () => {
    const stores = createSettingsStores({ locale: "en" });
    const store = stores.speakingReasonsSettings;
    store.updateReason("stuck", { timing: "urgent" });
    expect(store.get().entries.find((r) => r.id === "stuck")?.timing).toBe("urgent");

    const rows = () =>
      (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons;
    const write = async (patch: Partial<Row>) =>
      applyPatch(stores, {
        character: {
          speaking_reasons: rows().map((row) => (row.id === "stuck" ? { ...row, ...patch } : row)),
        },
      });

    expect(
      await applyPatch(stores, {
        character: {
          speaking_reasons: rows().map((r) =>
            r.id === "stuck" ? { ...r, label: "Stuck again" } : r,
          ),
        },
      }),
    ).toEqual({
      direct: { "character.speaking_reasons": "ok" },
      allow: [],
    });
    expect(rows().find((r) => r.id === "stuck")).toMatchObject({
      label: "Stuck again",
      timing: "urgent",
      by: "agent",
    });

    store.updateReason("stuck", { timing: "urgent", enabled: false });
    const refusal =
      'error: only the user can set timing "urgent"; keeping a row urgent needs applies, skips and readiness unchanged, and enabled not turned on';

    for (const patch of [
      { applies: "Other applies." },
      { skips: "Other skips." },
      { readiness: "low" as const },
      { enabled: true },
    ]) {
      expect((await write(patch)).direct).toEqual({ "character.speaking_reasons": refusal });
    }

    expect(
      (await write({ label: "New", does: "Do it.", rest_until: "2099-01-01" })).direct,
    ).toEqual({ "character.speaking_reasons": "ok" });
    expect(
      (
        await write({
          timing: "now",
          applies: "Other applies.",
          skips: "Other skips.",
          readiness: "high",
        })
      ).direct,
    ).toEqual({ "character.speaking_reasons": "ok" });
  });

  it("refuses an agent write that makes a row urgent, naming the rule in one sentence", async () => {
    const stores = createSettingsStores({ locale: "en" });
    const rows = (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons;
    const refusal =
      'error: only the user can set timing "urgent"; keeping a row urgent needs applies, skips and readiness unchanged, and enabled not turned on';
    const promoted = rows.map((r) => (r.id === "again" ? { ...r, timing: "urgent" as const } : r));

    expect(await applyPatch(stores, { character: { speaking_reasons: promoted } })).toEqual({
      direct: { "character.speaking_reasons": refusal },
      allow: [],
    });
    expect(
      (
        await applyPatch(stores, {
          character: {
            speaking_reasons: [
              {
                id: "new",
                label: "Reason",
                applies: "It applies.",
                skips: "It skips.",
                does: "",
                timing: "urgent",
                readiness: "normal",
                enabled: true,
              },
            ],
          },
        })
      ).direct,
    ).toEqual({ "character.speaking_reasons": refusal });
    expect(
      (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons,
    ).toEqual(rows);
  });
});
