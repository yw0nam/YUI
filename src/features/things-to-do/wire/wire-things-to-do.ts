/** Character-window Things to do wiring: runs a pick and publishes the list's availability live. */

import type { EndpointsConfig } from "../../../contract";
import type { ThingsAvailability, ThingsPick } from "../../../io/bridge/message/things";
import type { FocusChoice, RestChoice } from "../../../settings/rest/rest-choices";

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
  setAvailability(value: ThingsAvailability): void;
}

export interface ThingsToDo {
  run(pick: ThingsPick): void;
  availability(): ThingsAvailability;
  dispose(): void;
}

export function wireThingsToDo(_deps: ThingsToDoDeps): ThingsToDo {
  return {
    run(_pick: ThingsPick) {},
    availability() {
      return "none";
    },
    dispose() {},
  };
}

export type { FocusChoice };
