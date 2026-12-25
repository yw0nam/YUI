export type PageId = "start" | "results" | "list" | "film" | "loading" | "watch" | "playing";
export type CursorSpot = "search" | "list" | "film" | "copy" | "play";

const el = document.createElement("div");

export const browser = {
  el,
  async open() {},
  page(id: PageId) {
    void id;
  },
  query(part: string) {
    void part;
  },
  async cursor(spot: CursorSpot | null, label?: string) {
    void spot;
    void label;
  },
  working(on: boolean) {
    void on;
  },
  offerPlay() {},
  async playPressed() {},
};
