/** Main only: holds her aside while Windows reports a presentation and the setting allows it. */

import { type OsEventListen, subscribeOsEvent } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import type { FlagSettingsStore } from "../../../settings/persisted-store";
import type { StepAsideClient } from "../io/step-aside-client";

export function wirePresentationHold(deps: {
  client: Pick<StepAsideClient, "setPresentation">;
  setting: Pick<FlagSettingsStore, "get" | "subscribe">;
  log: Logger;
  /** Injectable; defaults to the resolved Tauri listen. */
  listen?: OsEventListen;
}): () => void {
  const { client, setting, log } = deps;
  let presenting = false;
  // The shell starts not presenting, so an end before any hold changes nothing.
  let sent = false;
  const sync = (): void => {
    const on = presenting && setting.get().enabled;
    if (on === sent) return;
    sent = on;
    Promise.resolve(client.setPresentation(on)).catch((error: unknown) =>
      log.warn("presentation_hold_failed", { on, error: String(error) }),
    );
  };
  const unsubscribe = setting.subscribe(sync);
  let disposed = false;
  let unlisten: (() => void) | undefined;
  void subscribeOsEvent({
    listen: deps.listen,
    onTick: (payload) => {
      if (payload.event_name !== "os_presentation_mode") return;
      if (typeof payload.data.presenting !== "boolean") return;
      presenting = payload.data.presenting;
      sync();
    },
    log,
    subscribeTag: "presentation_subscribe_failed",
  }).then((result) => {
    // A subscription resolving after dispose must not leak its unlisten.
    if (disposed) result?.();
    else unlisten = result;
  });
  return () => {
    disposed = true;
    unsubscribe();
    unlisten?.();
    unlisten = undefined;
  };
}
