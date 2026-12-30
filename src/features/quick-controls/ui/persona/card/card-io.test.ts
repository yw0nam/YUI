// @vitest-environment jsdom
/**
 * card-io.test.ts — the card section's file actions.
 *
 * Pins `importDropped` and the export envelope of src/features/quick-controls/ui/persona/card/card-io.ts:
 * the outcome the drop cover shows for each port result, and the card text each save dialog gets.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readCard } from "../../../../../config/validators/persona/read-card";
import { type Card, EMPTY_CARD } from "../../../../../config/validators/persona/types";
import { createLogger } from "../../../../../logger";
import type { Span } from "../../../../../settings/active-hours/spans";
import { createPresetFromCard } from "../../../../../settings/preset/import-card-preset";
import { resolveStorageKey } from "../../../../../settings/preset/preset-keys";
import type { CustomEmotions } from "../../../../../settings/voice/filler-emotions";
import type { FillerSettings } from "../../../../../settings/voice/filler-settings";
import { setLocale } from "../../../../../ui/i18n";
import { type CardIoPorts, createCardIo } from "./card-io";

function mount(importDroppedPreset: CardIoPorts["importDroppedPreset"]) {
  return createCardIo({
    ports: {
      importPreset: vi.fn(async () => null),
      importDroppedPreset,
      importBusy: { isBusy: () => false, subscribe: () => () => {} },
      exportPresetFile: vi.fn(async () => "cancelled" as const),
      exportCardPng: vi.fn(async () => "cancelled" as const),
    },
    currentCard: () => EMPTY_CARD,
    entry: () => ({ id: "abcd1234", name: "Mio" }),
    filler: () => ({ pools: {}, emotions: {} }),
    activeHoursSpans: () => null,
    log: createLogger("card-io"),
  });
}

describe("createCardIo — importDropped", () => {
  beforeEach(() => setLocale("en"));

  it.each<[string, CardIoPorts["importDroppedPreset"], string]>([
    ["a busy gate", async () => "busy", "busy"],
    ["a created preset", async () => ({ presetId: "abcd1234" }), "imported"],
    [
      "an unreadable card",
      async () => {
        throw new Error("card_unreadable");
      },
      "unreadable",
    ],
    [
      "a refused drop",
      async () => {
        throw "unsupported file";
      },
      "failed",
    ],
  ])("%s answers its outcome", async (_label, port, outcome) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const io = mount(vi.fn(port));

    await expect(io.importDropped()).resolves.toBe(outcome);
  });
});

describe("createCardIo — export", () => {
  beforeEach(() => setLocale("en"));

  const CARD_SPANS: Span[] = [
    { start: "08:00", end: "12:00", pace: "low" },
    { start: "12:00", end: "22:00", pace: "normal" },
  ];

  async function exportExtensions(
    activeHoursSpans: () => Span[] | null,
    card: Card,
  ): Promise<Record<string, unknown>> {
    let cardJson: string | undefined;
    const io = createCardIo({
      ports: {
        importPreset: vi.fn(async () => null),
        importDroppedPreset: vi.fn(async () => "busy" as const),
        importBusy: { isBusy: () => false, subscribe: () => () => {} },
        exportPresetFile: vi.fn(async (req: { cardJson: string }) => {
          cardJson = req.cardJson;
          return { vrmIncluded: true, bytes: 1 };
        }),
        exportCardPng: vi.fn(async () => "cancelled" as const),
      },
      currentCard: () => card,
      entry: () => ({ id: "abcd1234", name: "Yui" }),
      filler: () => ({ pools: {}, emotions: {} }),
      activeHoursSpans,
      log: createLogger("card-io"),
    });
    await io.exportPreset({});
    return JSON.parse(cardJson!).data.extensions as Record<string, unknown>;
  }

  it("writes the edited spans into extensions.yui.active_hours", async () => {
    const edited: Span[] = [{ start: "09:00", end: "10:00", pace: "normal" }];
    const extensions = await exportExtensions(() => edited, {
      ...EMPTY_CARD,
      extensions: { yui: { active_hours: CARD_SPANS } },
    });
    expect((extensions.yui as Record<string, unknown>).active_hours).toEqual(edited);
  });

  it("with no edited spans, the card's own key passes through unchanged", async () => {
    const extensions = await exportExtensions(() => null, {
      ...EMPTY_CARD,
      extensions: { yui: { active_hours: CARD_SPANS, other: 1 } },
    });
    expect(extensions).toEqual({ yui: { active_hours: CARD_SPANS, other: 1 } });
  });
});

describe("createCardIo — filler emotions", () => {
  beforeEach(() => setLocale("en"));

  function memoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => void map.set(key, value),
      removeItem: (key) => void map.delete(key),
      clear: () => map.clear(),
      key: () => null,
      get length() {
        return map.size;
      },
    } as Storage;
  }

  async function exportedCard(
    pools: FillerSettings["customPools"],
    emotions: CustomEmotions,
  ): Promise<Card> {
    let cardJson: string | undefined;
    const io = createCardIo({
      ports: {
        importPreset: vi.fn(async () => null),
        importDroppedPreset: vi.fn(async () => "busy" as const),
        importBusy: { isBusy: () => false, subscribe: () => () => {} },
        exportPresetFile: vi.fn(async (req: { cardJson: string }) => {
          cardJson = req.cardJson;
          return { vrmIncluded: true, bytes: 1 };
        }),
        exportCardPng: vi.fn(async () => "cancelled" as const),
      },
      currentCard: () => EMPTY_CARD,
      entry: () => ({ id: "abcd1234", name: "Yui" }),
      filler: () => ({ pools, emotions }),
      activeHoursSpans: () => null,
      log: createLogger("card-io"),
    });
    await io.exportPreset({});
    return readCard(JSON.parse(cardJson!)).card;
  }

  function copiedStorage(): Storage {
    const storage = memoryStorage();
    storage.setItem(
      resolveStorageKey("yui.filler", "p1"),
      JSON.stringify({
        enabled: true,
        language: "ja",
        customPools: { en: { first: ["old"] } },
        customEmotions: { repeat: "sad" },
      }),
    );
    return storage;
  }

  async function importOver(storage: Storage, card: Card): Promise<void> {
    await createPresetFromCard({
      registry: {
        create: () => "p1",
        setThumbnail: () => true,
        activate: () => true,
        remove: () => true,
      },
      card,
      storage,
      fillerLocale: "ja",
    });
  }

  const storedFiller = (storage: Storage) =>
    JSON.parse(storage.getItem(resolveStorageKey("yui.filler", "p1"))!);

  it("carries her filler emotions on export and replaces a copied override on import", async () => {
    const emotionOnly = await exportedCard({}, { first: "happy" });
    const both = await exportedCard({ ja: { first: ["A"] } }, { first: "happy" });

    expect((emotionOnly.extensions as Record<string, unknown>).yui).toEqual({
      filler: { emotions: { first: "happy" } },
    });
    expect((both.extensions as Record<string, unknown>).yui).toEqual({
      filler: { ja: { first: ["A"] }, emotions: { first: "happy" } },
    });

    const bothStorage = copiedStorage();
    await importOver(bothStorage, both);
    expect(storedFiller(bothStorage)).toEqual({
      enabled: true,
      language: "ja",
      customPools: { ja: { first: ["A"] } },
      customEmotions: { first: "happy" },
    });

    const emotionStorage = copiedStorage();
    await importOver(emotionStorage, emotionOnly);
    expect(storedFiller(emotionStorage)).toEqual({
      enabled: true,
      language: "ja",
      customPools: {},
      customEmotions: { first: "happy" },
    });

    const phrasesStorage = copiedStorage();
    const phrasesOnly = await exportedCard({ ja: { first: ["B"] } }, {});
    await importOver(phrasesStorage, phrasesOnly);
    expect(storedFiller(phrasesStorage)).toEqual({
      enabled: true,
      language: "ja",
      customPools: { ja: { first: ["B"] } },
      customEmotions: {},
    });
  });
});
