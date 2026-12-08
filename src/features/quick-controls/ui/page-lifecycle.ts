/** Dispatches the settings panel's lifecycle hooks across every present page in rail order. */

import {
  APP_PAGES,
  CHARACTER_PAGES,
  type SettingsPage,
} from "../../../settings/panels/settings-pages";
import type { PageView } from "./page-view";

export type PageRecord = Readonly<Record<SettingsPage, PageView | undefined>>;

const ORDER: readonly SettingsPage[] = [...CHARACTER_PAGES, ...APP_PAGES];

/** Present page ids in rail order (character pages, then app pages). */
export function pageIds(pages: PageRecord): SettingsPage[] {
  return ORDER.filter((id) => pages[id] !== undefined);
}

/** Reads stored values into every present page in rail order. */
export function refreshPages(pages: PageRecord): void {
  for (const id of pageIds(pages)) {
    pages[id]?.refresh?.();
  }
}

/** Runs the entered hook for `id` when `id` is a present page. */
export function enterPage(pages: PageRecord, id: string): void {
  if (!ORDER.includes(id as SettingsPage)) return;
  pages[id as SettingsPage]?.entered?.();
}

/** Lands unsaved input and stops running work on every present page in rail order. */
export function closePages(pages: PageRecord): void {
  for (const id of pageIds(pages)) {
    pages[id]?.close?.();
  }
}

/** Releases resources held for the window's life on every present page in rail order. */
export function disposePages(pages: PageRecord): void {
  for (const id of pageIds(pages)) {
    pages[id]?.dispose?.();
  }
}
