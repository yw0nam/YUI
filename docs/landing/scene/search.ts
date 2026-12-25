import { typeOut, wait } from "../shared/clock";
import type { StoryPorts } from "../story";
import { hush } from "../voice";
import type { CursorSpot, PageId } from "./browser";

export interface SearchBrowser {
  open(): Promise<void>;
  page(id: PageId): void;
  query(part: string): void;
  cursor(spot: CursorSpot | null, label?: string): Promise<void>;
  working(on: boolean): void;
  playPressed(): Promise<void>;
}

export const QUERY = "feel-good public domain movie about 90 minutes";
const TYPE_PER_SECOND = 26;
/** How long the free copy takes to open, and when it counts as slow. */
const COPY_LOAD_MS = 2300;
const SLOW_MS = 1400;

export function createSearch(port: SearchBrowser): StoryPorts["search"] {
  return {
    async toList() {
      await port.open();
      port.page("start");
      port.working(true);
      const moved = port.cursor("search", "click the search box");
      await typeOut(QUERY, TYPE_PER_SECOND, (part) => port.query(part));
      await moved;
      port.page("results");
      await port.cursor("list", "check a result");
      port.page("list");
      await port.cursor("film", "check His Girl Friday");
    },
    openFilm() {
      port.page("film");
    },
    async toCopy(onSlow) {
      await port.cursor("copy", "open the free copy");
      port.page("loading");
      await wait(SLOW_MS);
      onSlow();
      await wait(COPY_LOAD_MS - SLOW_MS);
      port.page("watch");
      await port.cursor(null);
      port.working(false);
    },
    async pressPlay() {
      const pressed = port.playPressed();
      await port.cursor("play");
      await pressed;
    },
    showFilm() {
      port.page("playing");
      void port.cursor(null);
      hush();
    },
  };
}
