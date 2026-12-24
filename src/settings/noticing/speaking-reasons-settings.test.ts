// @vitest-environment jsdom
/** speaking-reasons-settings.test.ts — each character's speaking reasons: seeds, locale sync, expiry, the agent's whole-list write and the quiet switch. */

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

const SEED_EN: Row[] = [
  {
    id: "again",
    label: "What you were looking for",
    applies: "You search for a document, tab or note you had open a few days ago.",
    skips: "You are skimming pages you have never opened.",
    does: "",
    timing: "now",
    readiness: "normal",
    enabled: true,
  },
  {
    id: "stuck",
    label: "Where you are stuck",
    applies: "The same error comes back, or you go back and forth between the same two windows.",
    skips: "You are in a call or presenting, or you compare two files on purpose.",
    does: "",
    timing: "now",
    readiness: "normal",
    enabled: true,
  },
  {
    id: "missed",
    label: "Something you missed",
    applies: "An unread message is about the work on your screen.",
    skips: "A Focus is running.",
    does: "",
    timing: "now",
    readiness: "normal",
    enabled: true,
  },
  {
    id: "late",
    label: "Time for a rest",
    applies: "You work far later than on other days, or for hours without a break.",
    skips: "You told me about a deadline today.",
    does: "",
    timing: "break",
    readiness: "normal",
    enabled: true,
  },
  {
    id: "chat",
    label: "Something to chat about",
    applies: "You open the same game again, or something I like is on the screen.",
    skips: "You are working.",
    does: "",
    timing: "break",
    readiness: "low",
    enabled: true,
  },
];

const SEED_KO = [
  {
    id: "again",
    label: "다시 찾던 것",
    applies: "며칠 전에 열어 봤던 문서나 탭, 메모를 다시 찾고 있을 때",
    skips: "처음 보는 페이지를 훑어보고 있을 때",
  },
  {
    id: "stuck",
    label: "막힌 것",
    applies: "같은 에러가 계속 나오거나, 같은 창 두 개를 계속 오가고 있을 때",
    skips: "통화나 발표 중일 때, 일부러 두 파일을 비교하고 있을 때",
  },
  {
    id: "missed",
    label: "놓친 것",
    applies: "지금 보고 있는 작업과 이어지는 안 읽은 메시지가 있을 때",
    skips: "집중하기가 켜져 있을 때",
  },
  {
    id: "late",
    label: "쉬어야 할 때",
    applies: "평소보다 훨씬 늦게까지 일하거나, 몇 시간째 쉬지 않고 있을 때",
    skips: "오늘 마감이 있다고 말해 줬을 때",
  },
  {
    id: "chat",
    label: "이야깃거리",
    applies: "같은 게임을 또 켰거나, 좋아하는 것이 화면에 있을 때",
    skips: "일하고 있을 때",
  },
];

const SEED_JA = [
  {
    id: "again",
    label: "探していたもの",
    applies: "数日前に開いた文書やタブ、メモをもう一度探しているとき",
    skips: "初めて見るページを流し読みしているとき",
  },
  {
    id: "stuck",
    label: "行き詰まっているところ",
    applies: "同じエラーがまた出たり、同じ二つのウィンドウを行き来したりしているとき",
    skips: "通話中や発表のとき、わざと二つのファイルを見比べているとき",
  },
  {
    id: "missed",
    label: "見落としていたもの",
    applies: "今見ている作業につながる未読のメッセージがあるとき",
    skips: "集中しているとき",
  },
  {
    id: "late",
    label: "休んだほうがいいとき",
    applies: "いつもよりずっと遅くまで作業しているとき、何時間も休まずにいるとき",
    skips: "今日が締め切りだと話してくれたとき",
  },
  {
    id: "chat",
    label: "話のたね",
    applies: "同じゲームをもう一度開いたとき、好きなものが画面にあるとき",
    skips: "作業しているとき",
  },
];

const textOf = (rows: Row[]) =>
  rows.map(({ id, label, applies, skips }) => ({ id, label, applies, skips }));

describe("speakingReasonsSettings", () => {
  it("seeds the five starting reasons in the chosen language with quiet off", () => {
    const en = createSettingsStores({ locale: "en" }).speakingReasonsSettings;

    expect(en.get()).toEqual({ quiet: false, entries: SEED_EN });
    localStorage.clear();
    expect(
      textOf(createSettingsStores({ locale: "ko" }).speakingReasonsSettings.get().entries),
    ).toEqual(SEED_KO);
    localStorage.clear();
    expect(
      textOf(createSettingsStores({ locale: "ja" }).speakingReasonsSettings.get().entries),
    ).toEqual(SEED_JA);
  });

  it("keeps fields written by another window when a stale instance writes", () => {
    const first = createSettingsStores({ locale: "en" });
    const second = createSettingsStores({ locale: "en" });

    first.speakingReasonsSettings.setQuiet(true);
    second.speakingReasonsSettings.updateReason("again", { label: "Changed elsewhere" });
    const fresh = createSettingsStores({ locale: "en" });

    expect(fresh.speakingReasonsSettings.get().quiet).toBe(true);
    expect(fresh.speakingReasonsSettings.get().entries.find((r) => r.id === "again")?.label).toBe(
      "Changed elsewhere",
    );
  });

  it("returns live rows without writing them and drops dead rows on the next write", () => {
    let now = new Date(2026, 11, 27, 12).getTime();
    const reasons = createSettingsStores({ locale: "en", now: () => now }).speakingReasonsSettings;
    reasons.updateReason("again", { until: "2026-12-27" });
    now = new Date(2026, 11, 28, 0, 1).getTime();
    const stored = () =>
      JSON.parse(localStorage.getItem("yui.speaking-reasons") ?? "null") as {
        entries: { id: string }[];
      };

    expect(reasons.current().entries.map((r) => r.id)).not.toContain("again");
    expect(stored().entries.map((r) => r.id)).toContain("again");
    expect(reasons.get().entries.map((r) => r.id)).not.toContain("again");
    expect(stored().entries.map((r) => r.id)).toContain("again");

    reasons.setQuiet(true);
    expect(stored().entries.map((r) => r.id)).not.toContain("again");
  });

  it("switches untouched seed text to the new locale and keeps an edited row", () => {
    const reasons = createSettingsStores({ locale: "ko" }).speakingReasonsSettings;

    reasons.updateReason("stuck", { label: "My own reason" });
    reasons.syncLocale("en");

    const rows = reasons.get().entries;
    expect(rows.find((r) => r.id === "again")).toEqual(SEED_EN[0]);
    expect(rows.find((r) => r.id === "stuck")?.label).toBe("My own reason");
  });

  it("removes a row past its until date and removes a one-use row when it is spent", () => {
    let now = new Date(2026, 11, 27, 12).getTime();
    const reasons = createSettingsStores({ locale: "en", now: () => now }).speakingReasonsSettings;
    reasons.updateReason("again", { until: "2026-12-27" });
    reasons.updateReason("stuck", { once: true });

    expect(reasons.get().entries.map((r) => r.id)).toContain("again");
    now = new Date(2026, 11, 28, 0, 1).getTime();
    expect(reasons.get().entries.map((r) => r.id)).not.toContain("again");
    reasons.spend("stuck");
    expect(reasons.get().entries.map((r) => r.id)).not.toContain("stuck");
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

  it("refuses a list past 30 rows or with a repeated id", async () => {
    const stores = createSettingsStores();
    const rows = (count: number): Row[] =>
      Array.from({ length: count }, (_, i) => ({
        id: `r${i}`,
        label: "Reason",
        applies: "It applies.",
        skips: "It skips.",
        does: "",
        timing: "now",
        readiness: "normal",
        enabled: true,
      }));

    expect(
      (await applyPatch(stores, { character: { speaking_reasons: rows(30) } })).direct,
    ).toEqual({
      "character.speaking_reasons": "ok",
    });
    expect(
      (await applyPatch(stores, { character: { speaking_reasons: rows(31) } })).direct,
    ).toEqual({
      "character.speaking_reasons": "error: invalid character.speaking_reasons",
    });
    expect(
      (
        await applyPatch(stores, {
          character: { speaking_reasons: [rows(1)[0]!, rows(1)[0]!] },
        })
      ).direct,
    ).toEqual({ "character.speaking_reasons": "error: invalid character.speaking_reasons" });
  });

  it("refuses rows past the caps, enabled rows without a label and applies and a past until, and takes z_none as an id", async () => {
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
    const stores = createSettingsStores({ locale: "en" });
    const write = (storesToUse: ReturnType<typeof createSettingsStores>, row: Row) =>
      applyPatch(storesToUse, { character: { speaking_reasons: [row] } });

    for (const row of [
      { ...base, id: "a".repeat(65) },
      { ...base, label: "a".repeat(81) },
      { ...base, applies: "a".repeat(501) },
      { ...base, skips: "a".repeat(501) },
      { ...base, label: "  " },
      { ...base, applies: "  " },
    ]) {
      expect((await write(stores, row)).direct).toEqual({
        "character.speaking_reasons": "error: invalid character.speaking_reasons",
      });
    }
    expect((await write(stores, { ...base, id: "z_none" })).direct).toEqual({
      "character.speaking_reasons": "ok",
    });
    expect(
      (
        await write(stores, {
          ...base,
          id: "a".repeat(64),
          label: "a".repeat(80),
          applies: "a".repeat(500),
          skips: "a".repeat(500),
        })
      ).direct,
    ).toEqual({ "character.speaking_reasons": "ok" });
    expect(
      (await write(stores, { ...base, enabled: false, label: "", applies: "" })).direct,
    ).toEqual({ "character.speaking_reasons": "ok" });

    const dated = createSettingsStores({
      locale: "en",
      now: () => new Date(2026, 11, 27, 12).getTime(),
    });
    expect((await write(dated, { ...base, until: "2026-12-26" })).direct).toEqual({
      "character.speaking_reasons": "error: invalid character.speaking_reasons",
    });
    expect((await write(dated, { ...base, until: "2026-12-27" })).direct).toEqual({
      "character.speaking_reasons": "ok",
    });
  });

  it("reads and writes the quiet switch beside the rows", async () => {
    const stores = createSettingsStores();
    const character = readDocument(stores).character as { speaks_when_quiet: boolean };
    expect(character.speaks_when_quiet).toBe(false);

    expect(await applyPatch(stores, { character: { speaks_when_quiet: true } })).toEqual({
      direct: { "character.speaks_when_quiet": "ok" },
      allow: [],
    });
    expect(
      (readDocument(stores).character as { speaks_when_quiet: boolean }).speaks_when_quiet,
    ).toBe(true);
  });

  it("adds a disabled blank reason and stops at 30 rows", () => {
    const reasons = createSettingsStores({ locale: "en" }).speakingReasonsSettings;

    expect(reasons.addReason()).toEqual({
      id: expect.any(String),
      label: "",
      applies: "",
      skips: "",
      does: "",
      timing: "break",
      readiness: "normal",
      enabled: false,
    });
    for (let i = 0; i < 25; i++) reasons.addReason();
    expect(reasons.get().entries).toHaveLength(30);
    expect(reasons.addReason()).toBeNull();
  });

  it("requires does on every row and takes up to 500 characters", async () => {
    const stores = createSettingsStores({ locale: "en" });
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
    const write = (row: object) => applyPatch(stores, { character: { speaking_reasons: [row] } });
    const { does: _dropped, ...noDoes } = base;

    expect((await write(noDoes)).direct).toEqual({
      "character.speaking_reasons": "error: invalid character.speaking_reasons",
    });
    expect((await write({ ...base, does: "a".repeat(501) })).direct).toEqual({
      "character.speaking_reasons": "error: invalid character.speaking_reasons",
    });
    expect((await write({ ...base, does: "a".repeat(500) })).direct).toEqual({
      "character.speaking_reasons": "ok",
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

  it("keeps what she does and clears rest_until with null through the store", () => {
    const reasons = createSettingsStores({ locale: "en" }).speakingReasonsSettings;

    reasons.updateReason("again", { does: "Search my notes for it." });
    reasons.updateReason("again", { rest_until: "2099-01-01" });
    expect(reasons.get().entries[0]).toMatchObject({
      does: "Search my notes for it.",
      rest_until: "2099-01-01",
    });

    reasons.updateReason("again", { rest_until: null });
    expect(reasons.get().entries[0]?.rest_until).toBeUndefined();
    expect(reasons.get().entries[0]?.does).toBe("Search my notes for it.");
  });

  it("lets the user set urgent through the store and keeps it when the agent edits the row", async () => {
    const stores = createSettingsStores({ locale: "en" });
    const store = stores.speakingReasonsSettings;
    store.updateReason("stuck", { timing: "urgent" });
    expect(store.get().entries.find((r) => r.id === "stuck")?.timing).toBe("urgent");

    const rows = (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons;
    const next = rows.map((r) => (r.id === "stuck" ? { ...r, label: "Stuck again" } : r));

    expect(await applyPatch(stores, { character: { speaking_reasons: next } })).toEqual({
      direct: { "character.speaking_reasons": "ok" },
      allow: [],
    });
    expect(
      (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons.find(
        (r) => r.id === "stuck",
      ),
    ).toMatchObject({ label: "Stuck again", timing: "urgent", by: "agent" });
  });

  it("refuses an agent write that makes a row urgent, naming the rule in one sentence", async () => {
    const stores = createSettingsStores({ locale: "en" });
    const rows = (readDocument(stores).character as { speaking_reasons: Row[] }).speaking_reasons;
    const refusal =
      'error: only the user can set timing "urgent"; keep urgent only on rows that were already urgent under the same id';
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
