/**
 * Core i18n module.
 *
 * Single source for locale type, persisted locale, lookup, interpolation, and
 * subscriber notification. Dictionaries live in ./i18n/{en,ja,ko}.ts.
 */

import { localStorageStore } from "../settings/persisted-store";
import en from "./i18n/en";
import ja from "./i18n/ja";
import ko from "./i18n/ko";
import { particleAfter } from "./i18n/particles";

export type Locale = "en" | "ja" | "ko";

export const DEFAULT_LOCALE: Locale = "en";

export const LOCALES: Locale[] = ["en", "ja", "ko"];

export const LOCALE_DISPLAY_NAMES: Record<Locale, string> = {
  en: "English",
  ja: "日本語",
  ko: "한국어",
};

const VALID_LOCALES = new Set<string>(LOCALES);

const STORAGE_KEY = "yui.locale";
const _storage = localStorageStore<string>(STORAGE_KEY);

const _dicts: Record<Locale, Record<string, string>> = { en, ja, ko };

function _isValidLocale(v: unknown): v is Locale {
  return typeof v === "string" && VALID_LOCALES.has(v);
}

// Maps navigator.language to the closest supported locale for first-run detection.
function _detectLocale(): Locale {
  const lang = typeof navigator !== "undefined" ? navigator.language : "";
  if (lang.startsWith("ko")) return "ko";
  if (lang.startsWith("ja")) return "ja";
  return DEFAULT_LOCALE;
}

// Hydrate from storage; when nothing is persisted, detect from the OS language.
function _hydrate(): Locale {
  const raw = _storage.load();
  return _isValidLocale(raw) ? raw : _detectLocale();
}

let _locale: Locale = _hydrate();

function _applyDocumentLanguage(): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = _locale;
  }
}
_applyDocumentLanguage();

const _subscribers = new Set<(l: Locale) => void>();

export function getLocale(): Locale {
  return _locale;
}

export function setLocale(l: Locale): void {
  _locale = l;
  _storage.save(l);
  _applyDocumentLanguage();
  for (const fn of _subscribers) fn(l);
}

/**
 * Re-reads the persisted locale and applies it if it changed (cross-window sync
 * via the settings bridge). Does not re-persist; notifies subscribers so hosts
 * re-render. No-op when the stored locale matches the in-memory one.
 */
export function reloadFromStorage(): void {
  const next = _hydrate();
  if (next === _locale) return;
  _locale = next;
  _applyDocumentLanguage();
  for (const fn of _subscribers) fn(next);
}

const PLACEHOLDER = /\{(\w+)\}(?:(["”]?)(이\(가\)|은\(는\)|을\(를\)))?/g;

/**
 * Looks up a translation key.
 * Order: dict[locale][key] → dict.en[key] → key itself.
 * If vars is provided, replaces {name}-style placeholders in the resolved value, and a Korean
 * particle pair right after one ("{name}이(가)", quoted or not) with the form its value takes.
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  const value = _dicts[_locale][key] ?? _dicts.en[key] ?? key;
  if (!vars) return value;
  return value.replace(PLACEHOLDER, (match, name, quote = "", pair = "") => {
    const v = vars[name];
    return v !== undefined ? `${v}${quote}${particleAfter(String(v), pair)}` : match;
  });
}

/**
 * Registers a subscriber invoked on every setLocale call.
 * Returns an unsubscribe function.
 */
export function subscribe(fn: (l: Locale) => void): () => void {
  _subscribers.add(fn);
  return () => _subscribers.delete(fn);
}
