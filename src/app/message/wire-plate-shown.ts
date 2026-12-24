/** Whether the character window's name plate shows: only beside a second open character, where it says who speaks. */

import { type PetWindows, readOpenPresetIds } from "../../settings/preset/pet-windows";
import type { MessagePlate } from "../../ui/message/message-plate";

export function wirePlateShown(deps: {
  plate: Pick<MessagePlate, "setShown">;
  petWindows: Pick<PetWindows, "subscribe">;
}): () => void {
  const render = (): void => deps.plate.setShown(readOpenPresetIds().length > 1);
  render();
  return deps.petWindows.subscribe(render);
}
