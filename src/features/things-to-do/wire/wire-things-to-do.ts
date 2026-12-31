/** Character-window Things to do wiring: runs a pick and publishes the list's availability live. */

import { type EndpointsConfig, isWebSocketApi } from "../../../contract";
import { isChatConfigured } from "../../../dispatcher/backend/backend-caller";
import type { ThingsAvailability, ThingsPick } from "../../../io/bridge/message/things";
import { effectiveChatApi } from "../../../settings/backend/endpoints-settings";
import type { RestChoice } from "../../../settings/rest/rest-choices";
import type { PopoverHost } from "../../../ui/surfaces/popover-host";
import { createThingsPopover } from "../ui/things-popover";

export interface ThingsToDoDeps {
  host: PopoverHost | null;
  /** Opens the input her chat uses with its list beside it; calls `openHere` when that input is this window's. */
  summonThings(openHere: () => void): void;
  onWindowBlur(onBlur: () => void): Promise<() => void>;
  userInput: { submit(text: string): void };
  restSettings: { start(choice: RestChoice): void };
  endpointsSettings: {
    get(): { chat_api: string };
    subscribe(cb: () => void): () => void;
  };
  getEndpoints(): Pick<EndpointsConfig, "chat_base_url">;
  getDefaultChatApi(): string | undefined;
  openSettings(page: "connection"): void;
  log: { info(event: string, fields: Record<string, unknown>): void };
  inFlight: () => boolean;
  noteInteraction: () => void;
  /** Publishes the availability to the message window's list. */
  setMessageAvailability(value: ThingsAvailability): void;
}

export interface ThingsToDo {
  /** Opens the input and the list beside it; a running turn keeps the list closed, as it disables the list's button. */
  open(): void;
  run(pick: ThingsPick): void;
  dispose(): void;
}

function currentAvailability(deps: ThingsToDoDeps): ThingsAvailability {
  if (!isChatConfigured(deps.getEndpoints())) return "none";
  const api = effectiveChatApi(deps.endpointsSettings.get().chat_api, deps.getDefaultChatApi());
  return isWebSocketApi(api) ? "agent" : "plain";
}

export function wireThingsToDo(deps: ThingsToDoDeps): ThingsToDo {
  function run(pick: ThingsPick): void {
    if (pick.kind === "request") {
      if (deps.inFlight()) {
        deps.log.info("things_request_dropped", { reason: "busy" });
        return;
      }
      deps.userInput.submit(pick.text);
      deps.noteInteraction();
      return;
    }
    if (pick.kind === "focus") {
      deps.restSettings.start(pick.choice);
      deps.log.info("rest_set", { choice: pick.choice, via: "things_to_do" });
      return;
    }
    deps.openSettings("connection");
  }

  const popover = deps.host
    ? createThingsPopover({
        host: deps.host,
        onPick: run,
        onWindowBlur: deps.onWindowBlur,
      })
    : null;
  const publish = (): void => {
    const value = currentAvailability(deps);
    popover?.setAvailability(value);
    deps.setMessageAvailability(value);
  };
  publish();
  const off = deps.endpointsSettings.subscribe(publish);
  return {
    open() {
      deps.summonThings(() => popover?.open());
    },
    run,
    dispose() {
      off();
      popover?.dispose();
    },
  };
}
