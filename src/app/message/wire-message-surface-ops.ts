/** Draws each surface op from the pet window onto the surfaces, which the plate follows. */
import type { MessageBridge } from "../../io/bridge/message/message-bridge";
import { receiveSurfaceOp, type SurfacePort } from "../../io/bridge/message/surface-ops";
import type { ThingsAvailability } from "../../io/bridge/message/things";
import { focusWindow } from "../../io/window/geometry/companion-column";
import { createLogger } from "../../logger";
import type { MessagePlate } from "../../ui/message/message-plate";
import type { DraftSurfaces } from "../../ui/surfaces/surfaces";
import { createMessageInputPort } from "./message-input-port";
import type { MirroredName } from "./mirrored-name";

const log = createLogger("wire-message-surface-ops");

/** Draws each surface op the pet window sends onto this window's surfaces, and takes the character's name it sends. */
export function wireMessageSurfaceOps({
  bridge,
  surfaces,
  plate,
  name,
  focus = () => focusWindow("message"),
  things,
}: {
  bridge: MessageBridge;
  surfaces: DraftSurfaces;
  /** Shows that a card waits in her Ask window. */
  plate: Pick<MessagePlate, "setWaiting">;
  name: Pick<MirroredName, "set">;
  /** Takes OS focus for this window before its input opens. */
  focus?: () => Promise<void>;
  /** The message window's Things to do popover, which draws the availability it replays and opens when asked. */
  things: { setAvailability(value: ThingsAvailability): void; open(): void } | null;
}): void {
  surfaces.onCommandReplyClose(() => bridge.emitControl({ op: "command-reply-close" }));
  const port: SurfacePort = {
    ...surfaces,
    ...createMessageInputPort({
      surfaces,
      // A document focus in an unfocused webview leaves the keystrokes with the pet window.
      focus,
      emitDraft: (id, draft) =>
        bridge.emitControl({ op: "input-draft", id, ...(draft ? { draft } : {}) }),
      openList: () => things?.open(),
    }),
    setName: (n) => name.set(n),
    setWaiting: (waiting) => plate.setWaiting(waiting),
    setBusy: (busy) => {
      log.info("busy_recv", { busy });
      surfaces.setBusy(busy);
    },
    setThingsAvailability: (value) => things?.setAvailability(value),
  };
  bridge.onSurface((op) => {
    if (!receiveSurfaceOp(op, port, (c) => bridge.emitControl(c))) {
      log.warn("unhandled_surface_op", { op: JSON.stringify(op) });
    }
  });
}
