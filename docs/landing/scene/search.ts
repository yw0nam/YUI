import type { StoryPorts } from "../story";
import type { CursorSpot, PageId } from "./browser";

export interface SearchBrowser {
  open(): Promise<void>;
  page(id: PageId): void;
  query(part: string): void;
  cursor(spot: CursorSpot | null, label?: string): Promise<void>;
  working(on: boolean): void;
  playPressed(): Promise<void>;
}

export function createSearch(port: SearchBrowser): StoryPorts["search"] {
  void port;
  return {
    async toList() {},
    openFilm() {},
    async toCopy() {},
    async pressPlay() {},
    showFilm() {},
  };
}
