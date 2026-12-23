/** The ids whose pet window is wanted open, main's active character not among them. */

import { useSyncExternalStore } from "react";
import type { PetWindows } from "../../../../../settings/preset/pet-windows";

const none: readonly string[] = [];
const never = (): (() => void) => () => {};

export function useOpenCharacters(
  petWindows?: Pick<PetWindows, "get" | "subscribe">,
): readonly string[] {
  // One primitive, so a refused open's re-read repaints the rows and an equal list does not.
  const ids = useSyncExternalStore(
    petWindows?.subscribe ?? never,
    () => petWindows?.get().join(" ") ?? "",
  );
  return ids ? ids.split(" ") : none;
}
