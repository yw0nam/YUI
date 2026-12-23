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
  timing: "now" | "break";
  readiness: "low" | "normal" | "high";
  enabled: boolean;
  by?: "agent";
  until?: string;
  once?: true;
}

const SEED_EN: Row[] = [
  {
    id: "again",
    label: "Looking for it again",
    applies: "You search for a document, tab or note you had open a few days ago.",
    skips: "You are skimming pages you have never opened.",
    timing: "now",
    readiness: "normal",
    enabled: true,
  },
  {
    id: "stuck",
    label: "Stuck",
    applies: "The same error comes back, or you go back and forth between the same two windows.",
    skips: "You are in a call or presenting, or you compare two files on purpose.",
    timing: "now",
    readiness: "normal",
    enabled: true,
  },
  {
    id: "missed",
    label: "Missed something",
    applies: "An unread message is about the work on your screen.",
    skips: "A Focus is running.",
    timing: "now",
    readiness: "normal",
    enabled: true,
  },
  {
    id: "late",
    label: "Overdoing it",
    applies: "You work far later than on other days, or for hours without a break.",
    skips: "You told me about a deadline today.",
    timing: "break",
    readiness: "normal",
    enabled: true,
  },
  {
    id: "chat",
    label: "Something to chat about",
    applies: "You open the same game again, or something I like is on the screen.",
    skips: "You are working.",
    timing: "break",
    readiness: "low",
    enabled: true,
  },
];

const SEED_KO = [
  {
    id: "again",
    label: "다시 찾는 중",
    applies: "며칠 전에 열어 봤던 문서나 탭, 메모를 다시 찾고 있을 때",
    skips: "처음 보는 페이지를 훑어보고 있을 때",
  },
  {
    id: "stuck",
    label: "헤매는 중",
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
    label: "무리하는 중",
    applies: "평소보다 훨씬 늦게까지 일하거나, 몇 시간째 쉬지 않고 있을 때",
    skips: "오늘 마감이 있다고 말해 줬을 때",
  },
  {
    id: "chat",
    label: "말 걸 거리",
    applies: "같은 게임을 또 켰거나, 좋아하는 것이 화면에 있을 때",
    skips: "일하고 있을 때",
  },
];

const SEED_JA = [
  {
    id: "again",
    label: "また探しているとき",
    applies: "数日前に開いた文書やタブ、メモをもう一度探しているとき",
    skips: "初めて見るページを流し読みしているとき",
  },
  {
    id: "stuck",
    label: "行き詰まっているとき",
    applies: "同じエラーがまた出たり、同じ二つのウィンドウを行き来したりしているとき",
    skips: "通話中や発表のとき、わざと二つのファイルを見比べているとき",
  },
  {
    id: "missed",
    label: "見落としているとき",
    applies: "今見ている作業につながる未読のメッセージがあるとき",
    skips: "集中しているとき",
  },
  {
    id: "late",
    label: "無理をしているとき",
    applies: "いつもよりずっと遅くまで作業しているとき、何時間も休まずにいるとき",
    skips: "今日が締め切りだと話してくれたとき",
  },
  {
    id: "chat",
    label: "話したいことがあるとき",
    applies: "同じゲームをもう一度開いたとき、好きなものが画面にあるとき",
    skips: "作業しているとき",
  },
];

const textOf = (rows: Row[]) =>
  rows.map(({ id, label, applies, skips }) => ({ id, label, applies, skips }));

describe("speakingReasonsSettings", () => {
  it("seeds the five starting reasons in the chosen language with quiet off", () => {
    const en = createSettingsStores({ locale: "en" }).speakingReasonsSettings;
    expect(en).toBeDefined();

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
    expect(reasons).toBeDefined();

    reasons.updateReason("stuck", { label: "My own reason" });
    reasons.syncLocale("en");

    const rows = reasons.get().entries;
    expect(rows.find((r) => r.id === "again")).toEqual(SEED_EN[0]);
    expect(rows.find((r) => r.id === "stuck")?.label).toBe("My own reason");
  });

  it("removes a row past its until date and removes a one-use row when it is spent", () => {
    let now = new Date(2026, 11, 27, 12).getTime();
    const reasons = createSettingsStores({ locale: "en", now: () => now }).speakingReasonsSettings;
    expect(reasons).toBeDefined();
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

  it("refuses rows past the caps, enabled rows without a label and applies, the z_none id and a past until", async () => {
    const base: Row = {
      id: "r1",
      label: "Reason",
      applies: "It applies.",
      skips: "It skips.",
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
      { ...base, id: "z_none" },
    ]) {
      expect((await write(stores, row)).direct).toEqual({
        "character.speaking_reasons": "error: invalid character.speaking_reasons",
      });
    }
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
    expect(reasons).toBeDefined();

    expect(reasons.addReason()).toEqual({
      id: expect.any(String),
      label: "",
      applies: "",
      skips: "",
      timing: "break",
      readiness: "normal",
      enabled: false,
    });
    for (let i = 0; i < 25; i++) reasons.addReason();
    expect(reasons.get().entries).toHaveLength(30);
    expect(reasons.addReason()).toBeNull();
  });
});
