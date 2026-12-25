import { createSurfaces } from "../../src/ui/surfaces/surfaces";
import type { AsideId, LineId } from "./lines";
import { $ } from "./shared/dom";

const bubble = createSurfaces({
  mount: $("pet"),
  tool: { showTool() {}, finishTool() {}, hideTool() {} },
  namePlate: true,
});
bubble.plate.setName("Yui");
bubble.leanTail("left");

/** How far her mouth is open now, 0 to 1. */
export function mouth(now: number) {
  void now;
  return 0;
}

/** Shows her own face on the bubble's name plate. */
export const showFace = (portrait: string | null | undefined) =>
  bubble.plate.setFace({ id: "yui", name: "Yui", ...(portrait && { portrait }) });

export const showSound = () => {};

/** Says the line in her bubble, aloud when the page may make sound. */
export async function say(id: LineId, onPhrase?: (n: number) => void): Promise<void> {
  void id;
  void onPhrase;
}

/** Says a short aside in her bubble, once per page and only in silence. */
export async function aside(id: AsideId): Promise<void> {
  void id;
}
