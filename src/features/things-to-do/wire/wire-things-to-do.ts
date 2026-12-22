/** Character-window Things to do wiring: runs a pick and publishes the list's availability live. */

import { type EndpointsConfig, isWebSocketApi } from "../../../contract";
import { isChatConfigured } from "../../../dispatcher/backend/backend-caller";
import type { ThingsAvailability, ThingsPick } from "../../../io/bridge/message/things";
import { effectiveChatApi } from "../../../settings/backend/endpoints-settings";
import type { RestChoice } from "../../../settings/rest/rest-choices";

export interface ThingsToDoDeps {
  userInput: { submit(text: string): void };
  restSettings: { start(choice: RestChoice, opts: { goal?: string }): void };
  endpointsSettings: {
    get(): { chat_api: string };
    subscribe(cb: () => void): () => void;
  };
  getEndpoints(): Pick<EndpointsConfig, "chat_base_url">;
  getDefaultChatApi(): string | undefined;
  openSettings(page: "conn"): void;
  log: { info(event: string, fields: Record<string, unknown>): void };
  inFlight: () => boolean;
  noteInteraction: () => void;
  setAvailability(value: ThingsAvailability): void;
}

export interface ThingsToDo {
  run(pick: ThingsPick): void;
  availability(): ThingsAvailability;
  dispose(): void;
}

function currentAvailability(deps: ThingsToDoDeps): ThingsAvailability {
  if (!isChatConfigured(deps.getEndpoints())) return "none";
  const api = effectiveChatApi(deps.endpointsSettings.get().chat_api, deps.getDefaultChatApi());
  return isWebSocketApi(api) ? "agent" : "plain";
}

export function wireThingsToDo(deps: ThingsToDoDeps): ThingsToDo {
  const publish = (): ThingsAvailability => {
    const value = currentAvailability(deps);
    deps.setAvailability(value);
    return value;
  };
  publish();
  const off = deps.endpointsSettings.subscribe(publish);
  return {
    run(pick) {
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
        deps.restSettings.start(pick.choice, { goal: pick.goal });
        deps.log.info("rest_set", { choice: pick.choice, via: "things_to_do" });
        return;
      }
      deps.openSettings("conn");
    },
    availability: () => currentAvailability(deps),
    dispose() {
      off();
    },
  };
}
