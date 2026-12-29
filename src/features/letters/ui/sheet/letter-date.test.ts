import { beforeEach, describe, expect, it } from "vitest";
import { type Locale, setLocale } from "../../../../ui/i18n";
import { letterDate } from "./letter-date";

const morning = new Date(2026, 4, 15, 8, 30).getTime();

beforeEach(() => {
  setLocale("en");
});

describe("letterDate", () => {
  it.each<[string, Locale, number, number, string]>([
    ["same local day", "en", new Date(2026, 4, 15, 0, 5).getTime(), morning, "Today"],
    [
      "late yesterday evening read this morning",
      "en",
      new Date(2026, 4, 14, 23, 50).getTime(),
      morning,
      "Yesterday",
    ],
    ["days under a week", "en", new Date(2026, 4, 12, 18, 0).getTime(), morning, "3 days ago"],
    ["one week", "en", new Date(2026, 4, 8, 12, 0).getTime(), morning, "Last week"],
    ["weeks under 30 days", "en", new Date(2026, 4, 1, 12, 0).getTime(), morning, "2 weeks ago"],
    ["months under a year", "en", new Date(2026, 3, 10, 12, 0).getTime(), morning, "Last month"],
    ["a year or more", "en", new Date(2025, 4, 10, 12, 0).getTime(), morning, "Last year"],
    ["Korean relative day", "ko", new Date(2026, 4, 12, 18, 0).getTime(), morning, "3일 전"],
  ])("formats %s (%s) as %j", (_, locale, at, now, expected) => {
    setLocale(locale);
    expect(letterDate(at, now)).toBe(expected);
  });
});
