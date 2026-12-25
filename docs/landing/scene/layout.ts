export interface HerPlace {
  head: { x: number; y: number };
  where: "standing" | "seated" | "close";
}

/** The page x her feet land on. */
export function arrivalX(): number {
  return 0;
}

/** The side her bubble's tail leans toward. */
export function cloudLean(): "left" | "right" {
  return "left";
}

/** Puts the browser beside her: she stands at its wall. Called once, before it opens. */
export function placeBrowser(herFeetX: number, standOff: number): { x: number; y: number } {
  void herFeetX;
  void standOff;
  return { x: 0, y: 0 };
}

/** Puts bubble, input, card and Quit around her as she is now. */
export function layout(her: HerPlace | null): void {
  void her;
}
