/** Push-to-talk shortcut row in Settings › Listening and bubble. */

import type { ReactNode } from "react";
import type { EndpointsConfig } from "../../../contract";
import type { Logger } from "../../../logger";
import type { PushToTalkSettingsStore } from "../../../settings/voice/push-to-talk-settings";
import type { Os } from "../../../tauri-env";
import type { RefusedShortcut } from "../io/refused-shortcut";

export interface PushToTalkRowDeps {
  store: Pick<PushToTalkSettingsStore, "get" | "set" | "subscribe">;
  getEffective(): string;
  refused: Pick<RefusedShortcut, "get" | "subscribe">;
  getEndpoints?: () => EndpointsConfig | null;
  subscribeSttServer?: (cb: () => void) => () => void;
  os: Os;
  log: Logger;
}

export function createPushToTalkRow(_deps: PushToTalkRowDeps): () => ReactNode {
  return () => null;
}
