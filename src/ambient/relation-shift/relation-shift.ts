/** Routes relation changes toward the user to staging, turns, and the shown attitude. */
import type { Attitude } from "../../contract/types";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { RelationRecord } from "../../settings/relations/relations-store";
import type { Shift } from "./shift-detector";

export type ShownAttitude = Attitude | "none" | null;

export function createRelationShift(_deps: {
  readUser: () => RelationRecord | undefined;
  switchOn: () => boolean;
  replacing: () => boolean;
  onShift?: (shift: Shift) => void;
  pushTurn: EventBus["push"];
  now?: () => number;
}) {
  return {
    storeChanged() {},
    switchChanged() {},
    preview(_attitude: Attitude | null) {},
    shown: (): ShownAttitude => null,
    subscribeShown(_cb: (shown: ShownAttitude) => void): () => void {
      return () => {};
    },
    dispose() {},
  };
}
